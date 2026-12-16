import React, { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { TrackingPage } from './TrackingPage';
import { StyledText } from '@/components/StyledText';
import { FormField } from '@/design-system/components/forms/FormField';
import { StateView } from '@/design-system/components/feedback/StateView';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { normalizeSender } from '@/domain/automatic-tracking';
import { translate } from '@/localization/i18n';
import { automaticTrackingService } from '@/services/automatic-tracking-service';
import {
  invalidateTrackingScopes,
  useSenderRules
} from './useAutomaticTracking';
import { TrackingDemoNotice } from './components/TrackingDemoNotice';
import { TrackingEmptyState } from './components/TrackingEmptyState';

export function SenderRuleList() {
  return (
    <TrackingPage title={translate('tracking.senders.title')}>
      <SenderRuleContent />
    </TrackingPage>
  );
}

function SenderRuleContent() {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const query = useSenderRules();
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const senders = hasReadableSnapshot(query) ? (query.data ?? []) : [];
  const term = normalizeSender(search);
  const items = term
    ? senders.filter((sender) =>
        normalizeSender(sender.normalizedSender).includes(term) ||
        normalizeSender(sender.displayLabel).includes(term)
      )
    : senders;
  if (!hasReadableSnapshot(query))
    return (
      <StateView
        state={query.isLoading ? 'loading' : 'error'}
        title={translate(
          query.isLoading ? 'tracking.state.loading' : 'tracking.state.error'
        )}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => void query.refetch()}
      />
    );
  return (
    <View style={styles.stack}>
      <TrackingDemoNotice />
      <FinancialRefreshStatus query={query} />
      {saveFailed ? (
        <StyledText accessibilityRole="alert">
          {translate('tracking.state.error')}
        </StyledText>
      ) : null}
      {senders.length || search ? (
      <FormField
        label={translate('tracking.senders.search')}
        value={search}
        onChangeText={setSearch}
        variant="search"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        importantForAutofill="no"
        autoCapitalize="none"
      />
      ) : null}
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <TrackingEmptyState
            icon={term ? 'search' : 'notifications'}
            message={term ? undefined : translate('tracking.guide.senders')}
            title={translate(term ? 'tracking.senders.noMatches' : 'tracking.senders.empty')}
          />
        }
        renderItem={({ item }) => {
          const state = translate(
            item.enabled
              ? 'tracking.senders.enabled'
              : 'tracking.senders.disabled'
          );
          const action = translate(
            item.enabled ? 'tracking.action.disable' : 'tracking.action.enable'
          );
          return (
            <GroupedList label={item.displayLabel}>
              <NavigationRow
                label={item.displayLabel}
                description={state}
                status={action}
                disabled={saving || query.isError || query.isFetching}
                onPress={async () => {
                  if (saving || query.isError || query.isFetching) return;
                  setSaving(true);
                  setSaveFailed(false);
                  try {
                    const result =
                      await automaticTrackingService.saveSenderRule({
                        id: item.id,
                        sender: item.normalizedSender,
                        displayLabel: item.displayLabel,
                        institutionKey: item.institutionKey,
                        origin: item.origin,
                        enabled: !item.enabled,
                        trusted: item.trusted
                      });
                    await invalidateTrackingScopes(
                      client,
                      result.affectedScopes
                    );
                  } catch {
                    setSaveFailed(true);
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            </GroupedList>
          );
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.list, !senders.length && styles.emptyList]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { flex: 1, gap: 12, paddingHorizontal: 16 },
  list: { gap: 12, paddingBottom: 24, paddingHorizontal: 2 },
  emptyList: { paddingHorizontal: 0 }
});
