import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FloatingDialog } from '@/design-system/components/overlays/FloatingDialog';
import { DesignIcon } from '@/design-system/icons';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';
import { LockShieldIcon } from './AssistantIcons';

const titles = {
  ask: 'assistant.consent.title',
  manage: 'assistant.consent.enabled',
  retryWithdrawal: 'assistant.consent.withdraw'
} as const;

export function AssistantConsentDialog({
  mode,
  busy,
  ready,
  failed,
  onEnable,
  onWithdraw,
  onRetry,
  onPrivacy,
  onDismiss
}: {
  mode: 'ask' | 'manage' | 'retryWithdrawal';
  busy: boolean;
  /** The saved decision is loaded, so a new one can replace it. */
  ready: boolean;
  failed: boolean;
  onEnable: () => void;
  onWithdraw: () => void;
  onRetry?: () => void;
  onPrivacy: () => void;
  onDismiss: () => void;
}) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = React.useState(false);
  return (
    <FloatingDialog
      testIDPrefix="assistant-consent"
      busy={busy}
      closeButton={false}
      onDismiss={onDismiss}
      title={translate(titles[mode])}
      icon={<LockShieldIcon size={32} color={colors.content.link} />}
    >
      {mode === 'retryWithdrawal' ? null : (
        <StyledText style={[styles.body, { color: colors.content.secondary }]}>
          {translate('assistant.privacy.transactions')}
        </StyledText>
      )}
      {/* Who receives the data is part of the consent, one tap away. */}
      <View style={[styles.recipients, { backgroundColor: colors.surfaces.inset }]}>
        <Pressable
          testID="assistant-consent-recipients"
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
          style={styles.recipientsHeader}
        >
          <StyledText variant="subtitle" style={[styles.recipientsTitle, { color: colors.content.link }]}>
            {translate('assistant.consent.recipientsTitle')}
          </StyledText>
          <View style={expanded && styles.flipped}>
            <DesignIcon name="chevronDown" decorative size="sm" color={colors.content.link} />
          </View>
        </Pressable>
        {expanded ? (
          <>
            <StyledText variant="caption" style={[styles.recipientsText, { color: colors.content.secondary }]}>
              {translate('assistant.consent.recipients')}
            </StyledText>
            <ActionButton label="privacy.details" variant="quiet" disabled={busy} onPress={onPrivacy} />
          </>
        ) : null}
      </View>
      {failed ? (
        <StyledText accessibilityRole="alert" style={{ color: colors.status.danger }}>
          {translate('assistant.state.error')}
        </StyledText>
      ) : null}
      <View style={styles.actions}>
        {onRetry ? (
          <ActionButton label="designSystem.action.retry" variant="secondary" onPress={onRetry} style={styles.action} />
        ) : null}
        {mode === 'ask' ? (
          <ActionButton
            testID="assistant-consent-enable-button"
            label="assistant.action.enable"
            disabled={!ready || busy}
            loading={busy}
            onPress={onEnable}
            style={styles.action}
          />
        ) : (
          <ActionButton
            testID="assistant-consent-withdraw-button"
            label={mode === 'manage' ? 'assistant.consent.withdraw' : 'assistant.consent.retryWithdrawal'}
            variant="secondary"
            disabled={!ready || busy}
            loading={busy}
            onPress={onWithdraw}
            style={styles.action}
          />
        )}
        <ActionButton
          label={mode === 'ask' ? 'assistant.consent.notNow' : 'appShell.navigation.close'}
          variant="quiet"
          disabled={busy}
          onPress={onDismiss}
          style={styles.action}
        />
      </View>
    </FloatingDialog>
  );
}

const styles = StyleSheet.create({
  body: { alignSelf: 'stretch', textAlign: 'center', lineHeight: 26 },
  recipients: {
    alignSelf: 'stretch',
    borderRadius: radius.card,
    paddingHorizontal: spacing.md
  },
  recipientsHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    minHeight: minTouchTarget
  },
  recipientsTitle: { flex: 1, fontSize: 15, lineHeight: 24 },
  recipientsText: { fontSize: 14, lineHeight: 24 },
  flipped: { transform: [{ rotate: '180deg' }] },
  actions: { alignSelf: 'stretch', gap: spacing.sm },
  action: { borderRadius: 16 }
});
