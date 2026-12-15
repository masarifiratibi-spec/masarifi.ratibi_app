import React from 'react';
import { Alert, FlatList, StyleSheet, View } from 'react-native';
import { useAppShellStore } from '@/state/app-shell';
import { TrackingError } from '@/services/contracts/automatic-tracking-service';

import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { ActionButton } from '@/design-system/components/ActionButton';
import { StateView } from '@/design-system/components/feedback/StateView';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { usePreferenceStore } from '@/state/preferences';
import { formatDateTime } from '@/utils/format-financial-value';
import { translate } from '@/localization/i18n';
import { automaticTrackingService } from '@/services/automatic-tracking-service';
import { trackingReasonSummary } from './tracking-display';
import { TrackingDemoNotice } from './components/TrackingDemoNotice';
import {
  useTrackingMutation,
  useTrackingHistory
} from './useAutomaticTracking';

import { TrackingPage } from './TrackingPage';

export function TrackingHistoryList() {
  return (
    <TrackingPage title={translate('tracking.action.history')}>
      <TrackingHistoryListContent />
    </TrackingPage>
  );
}

function TrackingHistoryListContent() {
  const locale = usePreferenceStore((state) => state.locale);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  const clear = useTrackingMutation<{ ownerId: string | null }, number>(
    (intent) => {
      if (
        (useAppShellStore.getState().session?.userId ?? null) !== intent.ownerId
      )
        throw new TrackingError('permission_required');
      return automaticTrackingService.clearHistory();
    }
  );
  const query = useTrackingHistory();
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
  return (
    <View style={styles.stack}>
      <TrackingDemoNotice />
      <FinancialRefreshStatus query={query} />
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          pending ? (
            <View accessibilityState={{ busy: true }} />
          ) : (
            <StateView
              state="empty"
              title={translate('tracking.history.empty')}
            />
          )
        }
        renderItem={({ item, index }) => {
          const action = translate(`tracking.history.${item.action}` as never);
          return (
            <GroupedList label={action}>
              <NavigationRow
                label={action}
                value={String(index + 1)}
                description={[
                  trackingReasonSummary(item.reasonCodes),
                  Number.isFinite(item.occurredAt)
                    ? formatDateTime(item.occurredAt, locale, timeZone)
                    : null
                ].filter(Boolean).join(' · ')}
              />
            </GroupedList>
          );
        }}
        contentContainerStyle={styles.list}
      />
      {clear.isError ? (
        <StateView state="error" title={translate('tracking.state.error')} />
      ) : null}
      <ActionButton
        label={translate('tracking.action.clearHistory')}
        onPress={() => {
          if (
            !hasReadableSnapshot(query) ||
            query.isError ||
            query.isFetching ||
            clear.isPending
          )
            return;
          Alert.alert(
            translate('tracking.action.clearHistory'),
            translate('tracking.history.clearPrompt'),
            [
              { text: translate('coreFinance.cancel'), style: 'cancel' },
              {
                text: translate('tracking.action.clearHistory'),
                style: 'destructive',
                onPress: () => clear.mutate({ ownerId })
              }
            ],
            { cancelable: true }
          );
        }}
        loading={clear.isPending}
        disabled={
          !hasReadableSnapshot(query) ||
          query.isError ||
          query.isFetching ||
          clear.isPending
        }
        variant="secondary"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { flex: 1, gap: 12, padding: 16 },
  list: { gap: 10, paddingHorizontal: 2, paddingBottom: 12 }
});
