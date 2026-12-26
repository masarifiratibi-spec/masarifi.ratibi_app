import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FloatingDialog } from '@/design-system/components/overlays/FloatingDialog';
import { DesignIcon } from '@/design-system/icons';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';

export function VoiceProcessingConsentDialog({
  granted,
  busy,
  failed,
  onDismiss,
  onConfirm,
  onManual
}: {
  granted: boolean;
  busy: boolean;
  failed: boolean;
  onDismiss: () => void;
  onConfirm: () => void;
  onManual: () => void;
}) {
  const { colors } = useTheme();
  return (
    <FloatingDialog
      testIDPrefix="voice-processing-consent"
      busy={busy}
      onDismiss={onDismiss}
      title={translate('voice.processingConsent.title')}
      icon={
        <DesignIcon
          name="voice"
          decorative
          color={colors.content.link}
          size="lg"
        />
      }
    >
      {Platform.OS === 'ios' ? (
        <StyledText style={[styles.disclosure, { color: colors.content.primary }]}>
          {translate('voice.processingConsent.summary')}
        </StyledText>
      ) : null}
      {failed ? (
        <StyledText
          accessibilityRole="alert"
          style={{ color: colors.status.danger }}
        >
          voice.processingConsent.error
        </StyledText>
      ) : null}
      <View style={styles.actions}>
        <ActionButton
          label={
            granted
              ? 'voice.processingConsent.withdraw'
              : 'voice.processingConsent.accept'
          }
          loading={busy}
          onPress={onConfirm}
          style={styles.action}
        />
        <ActionButton
          label="voice.processingConsent.decline"
          variant="quiet"
          disabled={busy}
          onPress={onManual}
          style={styles.action}
        />
      </View>
    </FloatingDialog>
  );
}

const styles = StyleSheet.create({
  disclosure: { alignSelf: 'stretch', textAlign: 'center', lineHeight: 26 },
  actions: { alignSelf: 'stretch', gap: 8, marginTop: 4 },
  action: { borderRadius: 16 }
});
