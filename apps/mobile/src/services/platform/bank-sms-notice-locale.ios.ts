import type { Locale } from '@/domain/foundation';
import {
  isBenchmarkReadOnly,
  resolveClientRuntime
} from '@/config/client-runtime';
import { currentLocale } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useAppShellStore } from '@/state/app-shell';
import { captureTrackingAdmission } from '@/state/tracking-admission';
import { readLogoutSessionAnchor } from '../live/auth-service';
import { bankSmsNative } from './bank-sms-bridge.ios';

export function canShowBankSmsDetails() {
  const preferences = usePreferenceStore.getState();
  const shell = useAppShellStore.getState();
  return Boolean(shell.hydrated && preferences.hydrated && !preferences.hideBalances &&
    !shell.privacyLock?.enabled && !shell.logoutQuiescingOwnerId);
}

let revision = 0;

export async function synchronizeBankSmsNotificationLocale(locale: Locale, allowPreview = false) {
  if (isBenchmarkReadOnly() || resolveClientRuntime().mode !== 'live') return;
  const request = ++revision;
  const session = useAppShellStore.getState().session;
  if (session?.status !== 'authenticated' || !session.userId) return;
  const admitted = captureTrackingAdmission(session.userId);
  const anchor = await readLogoutSessionAnchor(session.userId);
  admitted();
  if (
    request !== revision ||
    !anchor ||
    useAppShellStore.getState().session !== session ||
    currentLocale() !== locale
  )
    return;
  await bankSmsNative()?.updateNotificationLocale(
    session.userId,
    anchor,
    locale,
    allowPreview && canShowBankSmsDetails()
  );
}
