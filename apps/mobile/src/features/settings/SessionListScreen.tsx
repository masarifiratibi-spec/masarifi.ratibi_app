import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { useAppShellStore } from '@/state/app-shell';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StateView } from '@/design-system/components/feedback/StateView';
import type { RepresentativeSession } from '@/domain/settings';
import { useRevokeSession, useSettingsSessions } from './settings-queries';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { useTheme } from '@/state/theme-context';
import { leadingTextStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { router } from 'expo-router';

export function SessionListScreen() {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return <SessionListContent key={ownerId} />;
}

function SessionListContent() {
  const { colors } = useTheme();
  const sessions = useSettingsSessions();
  const revoke = useRevokeSession();
  const direction = usePreferenceStore((state) => state.direction);

  const pending =
    (sessions.isLoading || sessions.isPending) &&
    !hasReadableSnapshot(sessions);
  const readable = hasReadableSnapshot(sessions) && Boolean(sessions.data);
  const items = readable ? sessions.data : undefined;

  return (
    <ScrollView
      style={{ backgroundColor: colors.surfaces.page }}
      contentContainerStyle={styles.stack}
      accessibilityState={{ busy: pending }}
    >
      <AppBar
        direction={direction}
        onBack={() => router.back()}
        title={translateDynamic('settings.sessions.title')}
      />
      {pending ? (
        <StateView state="loading" title={translateDynamic('settings.sessions.loading')} />
      ) : !readable ? (
        <StateView
          state="error"
          title={translateDynamic('settings.sessions.error')}
          actionLabel={translateDynamic('designSystem.action.retry')}
          onAction={() => void sessions.refetch()}
        />
      ) : (
        <FinancialRefreshStatus query={sessions} />
      )}
      {readable && revoke.isPending ? (
        <StyledText accessibilityLiveRegion="polite">settings.sessions.pending</StyledText>
      ) : null}
      {readable && revoke.isError ? (
        <StyledText
          accessibilityRole="alert"
          style={[styles.failure, { color: colors.iconBadges.danger.foreground, backgroundColor: colors.iconBadges.danger.background }]}
        >
          settings.sessions.failure
        </StyledText>
      ) : null}
      {readable && (revoke.data?.value as RepresentativeSession | undefined)
        ?.isCurrentDevice ? (
        <StyledText>settings.sessions.currentCleared</StyledText>
      ) : null}
      {items?.map((session: RepresentativeSession) => (
        <SurfaceCard key={session.id} style={[styles.session, session.isCurrentDevice && { borderColor: colors.primary, borderWidth: 1.5 }]}>
          <StyledText variant="subtitle" style={leadingTextStyle(direction)}>
            {session.deviceLabel}
          </StyledText>
          <StyledText
            style={[
              leadingTextStyle(direction),
              {
                color: session.isCurrentDevice ? colors.content.link : colors.content.secondary,
                fontWeight: session.isCurrentDevice ? '700' : '500',
                lineHeight: 24
              }
            ]}
          >
            {session.isCurrentDevice
              ? 'settings.sessions.current'
              : `settings.sessions.${session.status}`}
          </StyledText>
          {!session.isCurrentDevice && session.status === 'active' ? (
            <ActionButton
              size="large"
              variant="secondary"
              label={translateDynamic('settings.sessions.revoke', {
                device: session.deviceLabel
              })}
              disabled={
                revoke.isPending || sessions.isError || sessions.isFetching
              }
              onPress={() => {
                if (revoke.isPending || sessions.isError || sessions.isFetching)
                  return;
                revoke.mutate({
                  sessionId: session.id,
                  operationId: `settings-revoke-session-${Date.now()}`
                });
              }}
            />
          ) : null}
        </SurfaceCard>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
    padding: 16,
    paddingBottom: 32
  },
  failure: { padding: 12, borderRadius: 12, lineHeight: 24 },
  session: {
    gap: 12
  }
});
