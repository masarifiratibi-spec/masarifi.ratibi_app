import React from 'react';
import { Platform, Pressable, StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useAppShellStore } from '@/state/app-shell';
import { ActionButton } from '@/design-system/components/ActionButton';
import { minTouchTarget } from '@/design-system/tokens';
import { translate } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';
import { AssistantConsentDialog } from './components/AssistantConsentDialog';
import { LockShieldIcon } from './components/AssistantIcons';
import {
  useAssistantConsent,
  useSetAssistantConsent
} from './assistant-queries';

const QuestionAdmission = React.createContext<{
  admit: () => boolean;
  /** Set only while the owner's consent is active. */
  manage?: () => void;
} | null>(null);

export function useQuestionAdmission() {
  return React.useContext(QuestionAdmission)?.admit ?? (() => Platform.OS !== 'ios');
}

/** Opens the active consent from a header, without taking space on the screen. */
export function AssistantConsentButton() {
  const { colors } = useTheme();
  const manage = React.useContext(QuestionAdmission)?.manage;
  if (!manage) return null;
  return (
    <Pressable
      testID="assistant-manage-consent"
      accessibilityRole="button"
      accessibilityLabel={translate('assistant.consent.manage')}
      onPress={manage}
      style={styles.button}
    >
      <LockShieldIcon size={24} color={colors.content.link} />
    </Pressable>
  );
}

export function AssistantQuestionDisclosure({
  children
}: React.PropsWithChildren) {
  const parent = React.useContext(QuestionAdmission);
  const owner = useAppShellStore((state) => state.session?.userId);
  if (Platform.OS !== 'ios' || parent) return <>{children}</>;
  return (
    <OwnerDisclosure key={owner ?? 'signed-out'} owner={owner}>
      {children}
    </OwnerDisclosure>
  );
}

function OwnerDisclosure({
  owner,
  children
}: React.PropsWithChildren<{ owner?: string | null }>) {
  const consent = useAssistantConsent();
  const change = useSetAssistantConsent();
  const decisionInFlight = React.useRef(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [open, setOpen] = React.useState<'ask' | 'manage' | null>(null);
  const [locallyWithdrawn, setLocallyWithdrawn] = React.useState(false);
  const [withdrawalFailed, setWithdrawalFailed] = React.useState(false);
  const pendingWithdrawal = withdrawalFailed || consent.data?.status === 'withdrawal_pending';
  const enabled = consent.data?.status === 'enabled' && !locallyWithdrawn;
  const busy = submitting || change.isPending;
  // A saved consent that arrives late answers the question by itself.
  React.useEffect(() => {
    if (enabled) setOpen((value) => (value === 'ask' ? null : value));
  }, [enabled]);
  const admit = () => {
    if (enabled && !consent.isError && !decisionInFlight.current && !change.isPending) return true;
    setOpen(enabled ? 'manage' : 'ask');
    void consent.refetch?.();
    return false;
  };
  const update = (enabled: boolean) => {
    if (
      decisionInFlight.current ||
      !consent.data ||
      !owner ||
      owner !== useAppShellStore.getState().session?.userId
    )
      return;
    decisionInFlight.current = true;
    setSubmitting(true);
    if (!enabled) setLocallyWithdrawn(true);
    change.mutate(
      {
        enabled,
        ownerId: owner,
        expectedVersion: consent.data.version,
        operationId: randomUUID()
      },
      {
        onSuccess: () => {
          decisionInFlight.current = false;
          setSubmitting(false);
          setWithdrawalFailed(false);
          setLocallyWithdrawn(!enabled);
          setOpen(null);
        },
        onError: () => {
          decisionInFlight.current = false;
          setSubmitting(false);
          setWithdrawalFailed(!enabled);
          setOpen(enabled ? 'ask' : 'manage');
          void consent.refetch();
        }
      }
    );
  };
  const dismiss = () => {
    if (!decisionInFlight.current) setOpen(null);
  };
  return (
    <QuestionAdmission.Provider
      value={{ admit, manage: enabled ? () => setOpen('manage') : undefined }}
    >
      {pendingWithdrawal && !open ? (
        <ActionButton label="assistant.consent.retryWithdrawal" variant="secondary"
          disabled={busy} onPress={() => update(false)} />
      ) : null}
      {children}
      {open ? (
        <AssistantConsentDialog
          mode={pendingWithdrawal ? 'retryWithdrawal' : open}
          busy={busy}
          ready={Boolean(consent.data) && !consent.isError}
          failed={Boolean(change.isError || consent.isError)}
          onEnable={() => update(true)}
          onWithdraw={() => update(false)}
          onRetry={consent.isError ? () => void consent.refetch() : undefined}
          // The dialog covers every route, so close it before opening the policy.
          onPrivacy={() => {
            dismiss();
            router.push({ pathname: '/(public)/legal', params: { document: 'privacy' } });
          }}
          onDismiss={dismiss}
        />
      ) : null}
    </QuestionAdmission.Provider>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    height: minTouchTarget,
    justifyContent: 'center',
    width: minTouchTarget
  }
});
