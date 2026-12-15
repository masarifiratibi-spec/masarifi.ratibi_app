import React from 'react';
import { useTheme } from '@/state/theme-context';
import { useAppShellStore } from '@/state/app-shell';
import { useTrackingKeywordDraft } from '@/features/tracking/useTrackingKeywordDraft';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { ScrollView, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { TrackingPage } from '@/features/tracking/TrackingPage';
import { KeywordEditor } from '@/features/onboarding/KeywordEditor';
import { translate } from '@/localization/i18n';
import { StateView } from '@/design-system/components/feedback/StateView';

export default function TrackingKeywordsRoute() {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return (
    <TrackingPage title={translate('tracking.keywords.title')}>
      <TrackingKeywordsContent key={ownerId} />
    </TrackingPage>
  );
}

function TrackingKeywordsContent() {
  const { colors } = useTheme();
  const { query, rules, readable, blocked, saving, error, save, setRules } =
    useTrackingKeywordDraft();
  const [saved, setSaved] = React.useState(false);
  if (!readable)
    return (
      <StateView
        state={query.isLoading ? 'loading' : 'error'}
        title={translate(
          query.isLoading ? 'tracking.state.loading' : 'tracking.state.error'
        )}
        actionLabel={
          query.isError ? translate('coreFinance.action.retry') : undefined
        }
        onAction={query.isError ? () => void query.refetch() : undefined}
      />
    );

  return (
    <>
      <ScrollView
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.stack}
      >
        <StyledText>{translate('tracking.keywords.permissionScope')}</StyledText>
        <FinancialRefreshStatus query={query} />
        <View pointerEvents={saving ? 'none' : 'auto'}>
          <KeywordEditor
            rules={rules}
            onChange={(next) => {
              setSaved(false);
              setRules(next);
            }}
          />
        </View>
      </ScrollView>
      <View style={styles.stack}>
        {error ? (
          <StyledText accessibilityRole="alert">
            {translate('appShell.error.persistenceFailed')}
          </StyledText>
        ) : saved ? (
          <StyledText accessibilityLiveRegion="polite">
            {translate('designSystem.state.success')}
          </StyledText>
        ) : null}
        <ActionButton
          size="large"
          label={translate('tracking.action.save')}
          onPress={async () => {
            setSaved(false);
            setSaved(await save());
          }}
          disabled={blocked}
          style={blocked ? { opacity: 1, backgroundColor: colors.surfaces.inset, borderColor: colors.border } : undefined}
          labelStyle={blocked ? { color: colors.textSecondary } : undefined}
          loading={saving}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  stack: { gap: 12, padding: 16 }
});
