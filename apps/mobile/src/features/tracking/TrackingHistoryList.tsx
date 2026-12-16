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
import { StyledText } from '@/components/StyledText';
import { leadingTextStyle } from '@/design-system/direction';
import { useTheme } from '@/state/theme-context';
import type { TrackingHistoryEntry } from '@/domain/automatic-tracking';
import { translate, translateDynamic } from '@/localization/i18n';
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

export function groupHistoryEntries(entries: readonly TrackingHistoryEntry[]) {
  const groups: { entry: TrackingHistoryEntry; count: number; events: TrackingHistoryEntry[] }[] = [];
  for (const entry of entries) {
    const previous = groups[groups.length - 1];
    if (
      previous && previous.entry.action === entry.action &&
      Math.floor(previous.entry.occurredAt / 60000) === Math.floor(entry.occurredAt / 60000) &&
      previous.entry.reasonCodes.join() === entry.reasonCodes.join()
    ) {
      previous.count += 1;
      previous.events.push(entry);
    } else {
      groups.push({entry, count: 1, events: [entry]});
    }
  }
  return groups;
}

function TrackingHistoryListContent() {
  const { colors } = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const [expanded, setExpanded] = React.useState<string | null>(null);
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
        data={groupHistoryEntries(items)}
        keyExtractor={({entry}) => entry.id}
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
        renderItem={({ item: {entry: item, count, events} }) => {
          const action = translate(`tracking.history.${item.action}` as never);
          return (
            <GroupedList label={action}>
              <NavigationRow
                label={action}
                value={count > 1 ? translateDynamic('tracking.guide.events', { count }) : undefined}
                description={trackingReasonSummary(item.reasonCodes)}
              />
              {Number.isFinite(item.occurredAt) ? (
                <StyledText style={[styles.timestamp, leadingTextStyle(direction), { color: colors.content.secondary }]}>
                  {formatDateTime(item.occurredAt, locale, timeZone)}
                </StyledText>
              ) : null}
              {count > 1 && (
                <ActionButton
                  variant={expanded === item.id ? 'secondary' : 'primary'}
                  accessibilityState={{ expanded: expanded === item.id }}
                  label={translate(expanded === item.id ? 'tracking.guide.less' : 'tracking.guide.more')}
                  onPress={() => setExpanded(expanded === item.id ? null : item.id)}
                  style={{ marginHorizontal: 12, marginBottom: 12 }}
                />
              )}
              {expanded === item.id && count > 1 && events.map((event, index) => (
                <NavigationRow
                  key={event.id}
                  label={translateDynamic('tracking.guide.event', { number: index + 1 })}
                  value={new Date(event.occurredAt).toLocaleTimeString(locale, {
                    timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit'
                  })}
                />
              ))}
            </GroupedList>
          );
        }}
        ListFooterComponent={
          <View style={styles.actions}>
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
              variant="quiet"
              style={{ alignSelf: 'center' }}
              labelStyle={{ color: colors.status.danger }}
            />
          </View>
        }
        contentContainerStyle={styles.list}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { flex: 1, gap: 12, padding: 16 },
  timestamp: { fontSize: 15, lineHeight: 23, paddingHorizontal: 16, paddingBottom: 12 },
  actions: { gap: 8, paddingTop: 8 },
  list: { gap: 14, paddingHorizontal: 2, paddingBottom: 12 }
});
