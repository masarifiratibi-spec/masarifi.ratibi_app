import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, type AppStateStatus, Image, ScrollView, StyleSheet, View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { translate } from '@/localization/i18n';
import type { BiometricService } from '@/services/contracts/app-shell-service';
import { useTheme } from '@/state/theme-context';

interface UnlockScreenProps {
  biometricService: BiometricService;
  onUnlock?: () => void | Promise<void>;
  sessionExpired?: boolean;
}

export function UnlockScreen({ biometricService, onUnlock, sessionExpired = false }: UnlockScreenProps) {
  const theme = useTheme();
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const mounted = useRef(false);
  const active = useRef(false);
  const attempt = useRef(0);
  const expired = useRef(sessionExpired);
  expired.current = sessionExpired;
  const startPrompt = useRef(unlockWithDevice);
  useLayoutEffect(() => {
    startPrompt.current = unlockWithDevice;
  });

  useEffect(() => {
    mounted.current = true;
    let prompted = false;
    const promptWhenActive = (state: AppStateStatus) => {
      if (state !== 'active' || prompted || expired.current) return;
      prompted = true;
      void startPrompt.current();
    };
    const subscription = AppState.addEventListener('change', promptWhenActive);
    promptWhenActive(AppState.currentState);
    return () => {
      subscription.remove();
      mounted.current = false;
      attempt.current += 1;
    };
    // Refreshing the session may make this mounted screen eligible for its first prompt.
  }, [sessionExpired]);

  async function unlockWithDevice() {
    if (active.current || expired.current) return;
    active.current = true;
    const currentAttempt = ++attempt.current;
    const current = () => mounted.current && currentAttempt === attempt.current && !expired.current;
    setPending(true);
    setStatus(null);
    try {
      const result = await biometricService.authenticate();
      if (!current()) return;
      if (result.status === 'authenticated') {
        await onUnlock?.();
        return;
      }
      if (result.status === 'cancelled') return;
      const messages = {
        failed: 'appShell.security.biometricFailed',
        locked_out: 'appShell.security.biometricLocked',
        unavailable: 'appShell.security.biometricUnavailable'
      } as const;
      setStatus(translate(messages[result.status]));
    } catch {
      if (current()) setStatus(translate('appShell.security.biometricUnavailable'));
    } finally {
      active.current = false;
      // An expired attempt can finish after the session recovers. Let the user retry.
      if (mounted.current && !expired.current) setPending(false);
    }
  }

  return (
    <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={styles.cover}>
      <View style={styles.recovery} accessibilityState={{ busy: pending && !sessionExpired }}>
        <Image source={require('../../../assets/brand-mark.png')} accessible={false} style={styles.logo} />
        <StyledText accessibilityRole="header" variant="headline" style={styles.center}>
          {translate(sessionExpired ? 'appShell.navigation.authRequired' : 'appShell.security.nativeUnlock')}
        </StyledText>
        {!sessionExpired ? (
          <StyledText
            accessibilityRole={status ? 'alert' : undefined}
            variant={status ? 'subtitle' : 'body'}
            style={[
              styles.center,
              { color: status ? theme.colors.textPrimary : theme.colors.textSecondary, lineHeight: 26 },
              status && {
                backgroundColor: theme.colors.iconBadges.danger.background,
                padding: theme.spacing.md,
                borderRadius: theme.radius.control
              }
            ]}
          >
            {status ?? translate('appShell.security.unlockHint')}
          </StyledText>
        ) : null}
        {pending && !sessionExpired ? <ActivityIndicator accessible={false} color={theme.colors.primary} /> : null}
        {!sessionExpired && !pending ? (
          <ActionButton size="large" label="appShell.security.biometricUnlock" onPress={() => void unlockWithDevice()} style={styles.retry} />
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cover: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 32 },
  recovery: { width: '100%', maxWidth: 400, alignItems: 'center', gap: 12 },
  logo: { width: 72, height: 72, marginBottom: 8 },
  center: { textAlign: 'center' },
  retry: { alignSelf: 'stretch', marginTop: 12 }
});
