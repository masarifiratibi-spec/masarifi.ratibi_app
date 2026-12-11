import React from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { StyledText } from '@/components/StyledText';
import { StateView } from '@/design-system/components/feedback/StateView';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { isSourceCurrencyReviewReason } from '@/domain/automatic-tracking';
import { translate, translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import {
  sourceCurrencyReviewContext,
  trackingReasonShort,
  trackingReasonSummary,
  trackingReviewAmount
} from './tracking-display';
import { useDuplicateCandidates, useReviewItems } from './useAutomaticTracking';
import { TrackingDemoNotice } from './components/TrackingDemoNotice';

export function ReviewQueue() {
  const query = useReviewItems();
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const duplicates = useDuplicateCandidates();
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
  // The list asks for one page. Say so when more waits behind it, so an
  // older message is not taken as lost.
  const more = Boolean(query.data?.nextCursor);
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={
        <>
          <StyledText variant="title">
            {translate('tracking.review.title')}
          </StyledText>
          <TrackingDemoNotice />
          <FinancialRefreshStatus query={query} />
          <FinancialRefreshStatus query={duplicates} />
          {items.length ? (
            <StyledText testID="review-queue-summary">
              {more
                ? translateDynamic('tracking.review.queueMore', { count: items.length })
                : translateDynamic('tracking.review.queueCount', { count: items.length })}
            </StyledText>
          ) : null}
        </>
      }
      ListEmptyComponent={
        pending ? (
          <View accessibilityState={{ busy: true }} />
        ) : (
          <StateView state="empty" title={translate('tracking.review.empty')} />
        )
      }
      renderItem={({ item }) => {
        const reason = trackingReasonShort(item.reasonCodes) ?? trackingReasonSummary(item.reasonCodes);
        const proposed = item.proposedValues;
        const duplicate = (
          hasReadableSnapshot(duplicates) ? duplicates.data : undefined
        )?.find(
          (candidate) => candidate.detectedEventId === item.detectedEventId
        );
        const sourceCurrencyReview = item.reasonCodes.some(isSourceCurrencyReviewReason);
        const context = sourceCurrencyReview
          ? sourceCurrencyReviewContext(proposed, timeZone)
          : typeof proposed.merchant === 'string' && proposed.merchant
            ? proposed.merchant
            : undefined;
        const amount = trackingReviewAmount(proposed, sourceCurrencyReview);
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
  stack: { gap: 12, padding: 16 }
});
