import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { isSourceCurrencyReviewReason } from '@/domain/automatic-tracking';
import { translate, translateDynamic } from '@/localization/i18n';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { usePreferenceStore } from '@/state/preferences';
import {
  firstDuplicateByEvent,
  sourceCurrencyReviewContext,
  trackingReasonShort,
  trackingReasonSummary,
  trackingReviewAmount
} from './tracking-display';
import { useDuplicateCandidates, useReviewItems } from './useAutomaticTracking';
import { TrackingDemoNotice } from './components/TrackingDemoNotice';
import { TrackingEmptyState } from './components/TrackingEmptyState';

import { TrackingPage } from './TrackingPage';

export function ReviewQueue() {
  return (
    <TrackingPage title={translate('tracking.review.title')}>
      <ReviewQueueContent />
    </TrackingPage>
  );
}

function ReviewQueueContent() {
  const query = useReviewItems();
  const { revealed } = useSensitiveVisibility();
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const duplicates = useDuplicateCandidates();
  const candidates = hasReadableSnapshot(duplicates) ? duplicates.data : undefined;
  const byEvent = React.useMemo(() => firstDuplicateByEvent(candidates), [candidates]);
  const pending =
    (query.isLoading || query.isPending) && !hasReadableSnapshot(query);
  if (!pending && !hasReadableSnapshot(query))
    return (
      <StateView
        state="error"
        title={translate('tracking.state.error')}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => void query.refetch()}
      />
    );
  const items = query.data?.items ?? [];
  // Restored data and interrupted downloads can both contain partial results.
  const more = Boolean(query.data?.nextCursor);
  return (
    <FlatList
      data={items}
      refreshing={Boolean(query.isRefetching || duplicates.isRefetching)}
      onRefresh={() => {
        void query.refetch();
        void duplicates.refetch();
      }}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={
        <>
          <TrackingDemoNotice />
          <FinancialRefreshStatus query={query} />
          <FinancialRefreshStatus query={duplicates} />
          {items.length ? (
            <StyledText testID="review-queue-summary" accessibilityRole="header" style={styles.summary}>
              {more
                ? translateDynamic('tracking.review.queueMore', { count: items.length })
                : translateDynamic('tracking.review.queueCount', { count: items.length })}
            </StyledText>
          ) : null}
          {more ? (
            <ActionButton
              label={translate('coreFinance.action.retry')}
              disabled={query.isFetching}
              onPress={() => void query.refetch()}
            />
          ) : null}
        </>
      }
      ListEmptyComponent={
        pending ? (
          <View accessibilityState={{ busy: true }} />
        ) : (
          <TrackingEmptyState
            icon="success"
            title={translate('tracking.review.empty')}
            message={translate('tracking.guide.review')}
          />
        )
      }
      renderItem={({ item }) => {
        const reason = trackingReasonShort(item.reasonCodes) ?? trackingReasonSummary(item.reasonCodes);
        const proposed = item.proposedValues;
        const duplicate = byEvent.get(item.detectedEventId);
        const sourceCurrencyReview = item.reasonCodes.some(isSourceCurrencyReviewReason);
        const context = sourceCurrencyReview
          ? sourceCurrencyReviewContext(proposed, timeZone)
          : typeof proposed.merchant === 'string' && proposed.merchant
            ? proposed.merchant
            : undefined;
        const amount = hideBalances && !revealed
          ? translate('planning.state.hidden')
          : trackingReviewAmount(proposed, sourceCurrencyReview);
        return (
          <GroupedList label={translate('tracking.review.title')}>
            <NavigationRow
              label={reason}
              description={context}
              value={amount}
              onPress={() =>
                router.push(
                  duplicate
                    ? `/tracking/duplicates/${duplicate.id}`
                    : `/tracking/review/${item.id}`
                )
              }
            />
          </GroupedList>
        );
      }}
      contentContainerStyle={styles.stack}
    />
  );
}

const styles = StyleSheet.create({
  summary: { fontWeight: '600', lineHeight: 24 },
  stack: { gap: 12, padding: 16, paddingBottom: 32 }
});
