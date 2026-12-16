import React from 'react';
import { router } from 'expo-router';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { translate } from '@/localization/i18n';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { useDeleteLocalData, usePrivacyRequest } from './settings-queries';
import { useTheme } from '@/state/theme-context';
import { StyledText } from '@/components/StyledText';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import { usePreferenceStore } from '@/state/preferences';
import { PrivacyExportPanel } from './PrivacyExportPanel';
import { AccountDeletionPanel } from './AccountDeletionPanel';
import { isFixtureModeEnabled } from '@/config/demo-mode';
import { LegalDocumentLinks } from '@/features/legal/LegalDocumentLinks';
import { useVoiceCapture } from '@/features/voice/useVoiceCapture';

export function PrivacySettingsScreen() {
  const { colors } = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const voice = useVoiceCapture({ permissionSync: 'on-demand' });
  const request = usePrivacyRequest();
  const localDelete = useDeleteLocalData();
  const tracking = usePreferenceStore((state) => state.trackingPersonalization);
  const assistantPersonalization = usePreferenceStore(
    (state) => state.assistantPersonalization
  );
  const analytics = usePreferenceStore((state) => state.analyticsEnabled);
  const update = usePreferenceStore(
    (state) => state.updateApplicationPreferences
  );
  const [review, setReview] = React.useState<
    'data_export' | 'local_delete' | null
  >(null);

  return (
    <ScrollView
      style={{ backgroundColor: colors.surfaces.page }}
      contentContainerStyle={styles.stack}
    >
      <AppBar
        title={translate('settings.privacy.title')}
        direction={direction}
        onBack={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/more')}
      />
      <SurfaceCard style={styles.section}>
        <SwitchRow readable
          label="settings.privacy.tracking"
          subtext={tracking
            ? 'settings.privacy.tracking.enabled'
            : 'settings.privacy.tracking.disabled'}
          value={tracking}
          onValueChange={(value) => update({ trackingPersonalization: value })}
        />
        {!tracking ? (
          <StyledText>settings.privacy.tracking.consequence</StyledText>
        ) : null}
        <SwitchRow readable
          label="settings.privacy.assistantPersonalization"
          subtext={assistantPersonalization
            ? 'settings.privacy.assistantPersonalization.enabled'
            : 'settings.privacy.assistantPersonalization.disabled'}
          value={assistantPersonalization}
          onValueChange={(value) => update({ assistantPersonalization: value })}
        />
        {!assistantPersonalization ? (
          <StyledText>
            settings.privacy.assistantPersonalization.consequence
          </StyledText>
        ) : null}
        <SwitchRow readable
          label="settings.privacy.analytics"
          accessibilityLabel={translate('settings.privacy.analytics')}
          subtext={analytics
            ? 'settings.privacy.analytics.enabled'
            : 'settings.privacy.analytics.disabled'}
          value={analytics}
          onValueChange={(value) => update({ analyticsEnabled: value })}
        />
        {voice.live ? (
          <>
            {Platform.OS === 'ios' ? (
              <>
                <StyledText>voice.processingConsent.data</StyledText>
                <StyledText>voice.processingConsent.purpose</StyledText>
                <StyledText>voice.processingConsent.choice</StyledText>
              </>
            ) : null}
            <ActionButton
              label="voice.processingConsent.manage"
              variant="secondary"
              onPress={voice.reviewProcessingConsent}
            />
          </>
        ) : null}
      </SurfaceCard>
      <SurfaceCard>
        <LegalDocumentLinks variant="rows" />
      </SurfaceCard>
      <View style={styles.dataIntro}>
        <StyledText variant="subtitle" accessibilityRole="header">
          settings.privacy.manageData
        </StyledText>
        <StyledText style={[styles.explanation, { color: colors.content.secondary }]}>
          settings.privacy.legalExplanation
        </StyledText>
      </View>
      <SurfaceCard style={styles.section}>
        <StyledText variant="subtitle" accessibilityRole="header">reports.export.title</StyledText>
        {isFixtureModeEnabled() ? (
          <>
            <ActionButton
              label="settings.privacy.exportReview"
              variant="secondary"
              onPress={() => setReview('data_export')}
            />
          </>
        ) : (
          <PrivacyExportPanel />
        )}
      </SurfaceCard>
      <View style={styles.deleteSection}>
        <ActionButton
          label="settings.privacy.localDelete"
          variant="secondary"
          labelStyle={{ color: colors.status.danger }}
          style={{ borderColor: colors.status.danger }}
          onPress={() => setReview('local_delete')}
        />
      </View>
      <AccountDeletionPanel />
      {review === 'data_export' ? (
        <ActionButton
          size="large"
          label="settings.privacy.confirmRequest"
          loading={request.isPending}
          onPress={() =>
            request.mutate({
              kind: review,
              operationId: `settings-${review}-${Date.now()}`
            })
          }
        />
      ) : null}
      {review === 'local_delete' ? (
        <ActionButton
          label="settings.privacy.confirmLocalDelete"
          loading={localDelete.isPending}
          variant="destructive"
          onPress={() =>
            localDelete.mutate({
              operationId: `settings-local-delete-${Date.now()}`
            })
          }
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
    padding: 16,
    paddingBottom: 32
  },
  dataIntro: { gap: 6, marginTop: 8 },
  explanation: { fontSize: 15, lineHeight: 24 },
  deleteSection: { marginTop: 8 },
  section: {
    gap: 12
  }
});
