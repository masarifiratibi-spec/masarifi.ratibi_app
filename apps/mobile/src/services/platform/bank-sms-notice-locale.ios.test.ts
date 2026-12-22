import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { canShowBankSmsDetails } from './bank-sms-notice-locale.ios';

it('keeps saved transaction details private during startup, balance hiding, app lock and logout', () => {
  const preferences = usePreferenceStore.getState();
  const shell = useAppShellStore.getState();
  try {
    useAppShellStore.setState({ hydrated: true, privacyLock: null, logoutQuiescingOwnerId: null });
    usePreferenceStore.setState({ hydrated: false, hideBalances: false });
    expect(canShowBankSmsDetails()).toBe(false);
    usePreferenceStore.setState({ hydrated: true });
    expect(canShowBankSmsDetails()).toBe(true);
    usePreferenceStore.setState({ hideBalances: true });
    expect(canShowBankSmsDetails()).toBe(false);
    usePreferenceStore.setState({ hideBalances: false });
    useAppShellStore.setState({ privacyLock: { enabled: true } as typeof shell.privacyLock });
    expect(canShowBankSmsDetails()).toBe(false);
    useAppShellStore.setState({ privacyLock: null, logoutQuiescingOwnerId: 'qa' });
    expect(canShowBankSmsDetails()).toBe(false);
  } finally {
    usePreferenceStore.setState(preferences);
    useAppShellStore.setState(shell);
  }
});
