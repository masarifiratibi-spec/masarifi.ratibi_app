import React from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StyledText } from '@/components/StyledText';
import { GoogleAccountSelector } from './GoogleAccountSelector';
import { AppleAccountSelector } from './AppleAccountSelector';
import { authService } from './auth-flow';
import { completeAuthenticatedSession } from './session-controller';
import { router } from 'expo-router';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useAppShellStore } from '@/state/app-shell';
import { stagingReportFilesEnabled } from '@/config/staging-report-files';
import { leaveExpiredReportQaSession } from '@/services/live/auth-service';
import { useLiveClerkSessionKey, useLiveIdentityStatus } from '@/services/live/clerk-context';
import { ActionButton } from '@/design-system/components/ActionButton';
import { LogoutRecoveryPanel } from './LogoutRecoveryPanel';
import { RegistrationLegalPreview } from '@/features/legal/RegistrationLegalPreview';
import { getLegalDocument } from '@/features/legal/legal-documents';
import { editorialFontFamilyForLocale } from '@/design-system/typography';
import { useTheme } from '@/state/theme-context';
import { colorTokens } from '@/design-system/tokens';
import { layoutDirectionStyle } from '@/design-system/direction';
import type { AuthResult } from '@/services/contracts/app-shell-service';

export function GoogleAuthScreen({
  mode = 'welcome'
}: { mode?: 'welcome' | 'sign-in' } = {}) {
  const theme = useTheme();
  const dark = theme.mode === 'dark';
  const foreground = dark ? theme.colors.content.primary : colorTokens.auth.content;
  const secondary = dark ? theme.colors.content.secondary : colorTokens.auth.secondary;
  const identity = useLiveIdentityStatus();
  const sessionKey = useLiveClerkSessionKey();
  const expired = useAppShellStore((state) => state.session?.status === 'expired');
  const recoverQaSession = stagingReportFilesEnabled() && expired && sessionKey;
  const [leaving, setLeaving] = React.useState(false);
  const [leaveFailed, setLeaveFailed] = React.useState(false);
  async function leaveQaSession() {
    if (!recoverQaSession || leaving) return;
    setLeaving(true);
    setLeaveFailed(false);
    try {
      await leaveExpiredReportQaSession(recoverQaSession);
    } catch {
      setLeaveFailed(true);
    } finally {
      setLeaving(false);
    }
  }
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const { height, fontScale } = useWindowDimensions();
  const compact = height < 720 || fontScale > 1.15;
  async function finishAuthentication(result: AuthResult) {
    if (result.status !== 'authenticated') return;
    await usePreferenceStore.getState().completeFirstLaunchOnboarding();
    router.replace(await completeAuthenticatedSession(result.session));
  }
  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[styles.fill, { backgroundColor: dark ? theme.colors.surfaces.page : colorTokens.auth.surface }]}
    >
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.content,
          layoutDirectionStyle(direction)
        ]}
      >
        <LogoutRecoveryPanel />
        <Image
          accessible={false}
          source={require('../../../assets/auth/saudi-courtyard.png')}
          resizeMode="cover"
          style={[styles.hero, { height: Math.min(480, height * (compact ? 0.36 : 0.52)) }]}
        />
        <View style={[styles.body, dark && { marginTop: theme.spacing.lg }]}>
          <View style={styles.intro}>
            <StyledText
              accessibilityRole="header"
              variant="headline"
              accessibilityLabel={translate('googleAuth.welcome').replace(
                /\n/g,
                ' '
              )}
              style={[
                styles.title,
                {
                  writingDirection: direction,
                  textAlign: 'center',
                  fontFamily: editorialFontFamilyForLocale(locale, 600),
                  color: foreground
                }
              ]}
            >
              {translate('googleAuth.welcome')}
            </StyledText>
            <StyledText
              style={[
                styles.supporting,
                {
                  writingDirection: direction,
                  textAlign: 'center',
                  color: secondary,
                  fontFamily: editorialFontFamilyForLocale(locale, 400)
                }
              ]}
            >
              {translate(
                Platform.OS === 'ios'
                  ? 'appleAuth.supporting'
                  : 'googleAuth.supporting'
              )}
            </StyledText>
          </View>
          <View style={styles.actions}>
            {mode === 'welcome' ? <RegistrationLegalPreview /> : null}
            {recoverQaSession ? (
              <>
                <StyledText accessibilityRole="alert">
                  {translate(leaveFailed ? 'appShell.error.unknown' : 'googleAuth.reportQaSessionRejected')}
                </StyledText>
                <ActionButton
                  label={translate('googleAuth.leaveReportQaSession')}
                  loading={leaving}
                  onPress={leaveQaSession}
                />
              </>
            ) : (
              <GoogleAccountSelector
                label={translate('googleAuth.continue')}
                signIn={() => authService.signInWithGoogle()}
                loading={identity.status === 'sso'}
                disabled={identity.status === 'loading'}
                buttonStyle={[
                  styles.googleButton,
                  { borderColor: colorTokens.auth.content }
                ]}
                labelStyle={{
                  color: colorTokens.auth.content,
                  fontFamily: editorialFontFamilyForLocale(locale, 600),
                  writingDirection: direction,
                  textAlign: 'center',
                  fontSize: 16
                }}
                messageStyle={{
                  color: foreground,
                  writingDirection: direction,
                  textAlign: 'auto'
                }}
                lifecycleMessage={
                  identity.status === 'cancelled'
                    ? Platform.OS === 'ios'
                      ? 'appleAuth.notCompleted'
                      : 'appShell.auth.google.cancelled'
                    : identity.status === 'incomplete'
                      ? Platform.OS === 'ios'
                        ? 'auth.incomplete'
                        : 'googleAuth.incomplete'
                      : identity.status === 'error'
                        ? 'appShell.error.unknown'
                        : undefined
                }
                onResult={finishAuthentication}
              />
            )}
            <AppleAccountSelector
              onResult={finishAuthentication}
              disabled={
                identity.status === 'loading' || identity.status === 'sso'
              }
            />
            {identity.status === 'loading' ? (
              <StyledText
                accessibilityLiveRegion="polite"
                style={{
                  color: secondary,
                  writingDirection: direction,
                  textAlign: 'auto'
                }}
              >
                {translate('appShell.state.loading')}
              </StyledText>
            ) : null}
            {identity.status === 'error' ? (
              <ActionButton
                label={translate('profileSetup.retry')}
                variant="quiet"
                labelStyle={{ color: foreground }}
                onPress={identity.retry}
              />
            ) : null}
          </View>
          <View style={styles.bottomSpace} />

          {mode === 'sign-in' ? (
            <View testID="sign-in-documents" style={styles.documents}>
              {(['terms', 'privacy'] as const).map((document) => (
                <Pressable
                  key={document}
                  accessibilityRole="button"
                  accessibilityLabel={getLegalDocument(locale, document).title}
                  onPress={() => router.push(`/legal?document=${document}`)}
                  style={styles.documentLink}
                >
                  <StyledText
                    variant="caption"
                    style={[
                      styles.legalText,
                      {
                        color: foreground,
                        writingDirection: direction,
                        fontFamily: editorialFontFamilyForLocale(locale, 400),
                        textDecorationLine: 'underline'
                      }
                    ]}
                  >
                    {getLegalDocument(locale, document).title}
                  </StyledText>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  hero: { width: '100%' },
  body: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingBottom: 8,
    marginTop: -24
  },
  intro: { alignItems: 'stretch' },
  title: { fontSize: 32, lineHeight: 46, fontWeight: '600' },
  supporting: { fontSize: 17, lineHeight: 28, marginTop: 8 },
  actions: { width: '100%', gap: 16, marginTop: 24 },
  googleButton: { minHeight: 56, borderRadius: 16 },
  bottomSpace: { flexGrow: 1, minHeight: 16 },
  documents: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: 24
  },
  documentLink: { minHeight: 48, minWidth: 48, justifyContent: 'center' },
  legalText: { fontSize: 16, lineHeight: 26, textAlign: 'center' }
});
