import React from 'react';
import { NavigationContext, StackActions, TabActions } from '@react-navigation/native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { notifyManager } from '@tanstack/react-query';
import { Platform } from 'react-native';

import HomeRoute from '@app/(tabs)/home';
import TransactionsRoute from '@app/(tabs)/transactions';
import AddRoute from '@app/(tabs)/add';
import ReportsRoute from '@app/(tabs)/reports';
import MoreRoute from '@app/(tabs)/more';
import * as financialReset from '@/services/financial-reset';
import AccountsRoute from '@app/accounts';
import AssistantRoute from '@app/assistant';
import { createClientDemoSession } from '@/domain/demo-session';
import { translate, translateDynamic } from '@/localization/i18n';
import { renderWithProviders, renderWithQueryData } from '@/test-utils/render';
import { settingsKeys } from '@/features/settings/settings-queries';
import { changeLocale } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import { settingsService } from '@/services/mocks/subscription-settings-service';
import { resetRuntimeIdentityData } from '@/storage/runtime-user-data-reset';
import type { UserProfile } from '@/domain/settings';
import { ProfileScreen } from '@/features/settings/ProfileScreen';
import { PrimaryShellHeader } from '@/features/shell/PrimaryShellHeader';

let mockSearchParams: { returnTo?: string } = {};

function renderFocusedReportsTab() {
  const navigation = {
    isFocused: () => true,
    addListener: () => () => undefined
  };
  return renderWithProviders(
    <NavigationContext.Provider
      value={navigation as unknown as React.ContextType<typeof NavigationContext>}
    >
      <ReportsRoute />
    </NavigationContext.Provider>
  );
}

const mockClerkName = jest.fn(() => null as string | null);
jest.mock('@clerk/expo', () => ({
  getClerkInstance: () => ({
    user: { id: 'user_fabricated_subject', fullName: mockClerkName() }
  })
}));

const publicProfile: UserProfile = {
  name: 'Saved Person',
  googleAccount: 's***@example.test',
  email: 'editable@example.test',
  avatar: 'default',
  phone: null,
  country: 'SA',
  currency: 'SAR',
  timeZone: 'Asia/Riyadh',
  completion: [],
  version: 1
};

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    dismissTo: jest.fn()
  },
  useLocalSearchParams: () => mockSearchParams,
  useFocusEffect: (callback: () => void) =>
    jest.requireActual<typeof React>('react').useEffect(callback, [callback]),
  Tabs: Object.assign(() => null, { Screen: () => null }),
  Stack: () => null
}));

jest.mock('@/services/mocks/core-finance-service', () => ({
  coreFinanceService: {
    getHomeSummary: jest.fn(async () => ({
      totalBalanceMinor: 0,
      currencyCode: 'SAR',
      isEstimated: false,
      components: [],
      excludedAccountIds: [],
      periodIncomeMinor: 0,
      periodExpenseMinor: 0,
      activeAccountCount: 0,
      recentTransactions: [],
      reviewCount: 0,
      pendingSyncCount: 0,
      dataState: 'ready'
    })),
    loadDraft: jest.fn(async () => null),
    listAccounts: jest.fn(async () => []),
    listAccountBalances: jest.fn(async () => []),
    listCategories: jest.fn(async () => []),
    listTransactions: jest.fn(async () => ({ items: [], total: 0 }))
  }
}));

jest.mock('@/services/mocks/assistant-notifications-service', () => ({
  assistantNotificationsService: {
    list: jest.fn(async (input: { unreadOnly?: boolean } = {}) => ({
      items: [],
      nextCursor: null,
      total: input.unreadOnly ? 7 : 0
    }))
  }
}));

jest.mock('@/features/assistant/assistant-queries', () => ({
  useAssistantConsent: jest.fn(),
  useAssistantInsights: jest.fn(),
  useAssistantAvailability: jest.fn(),
  useSetAssistantConsent: jest.fn(),
  useCreateAssistantConversation: jest.fn(),
  useAssistantConversations: jest.fn(),
  useAssistantConversation: jest.fn(),
  useAskAssistant: jest.fn(),
  useRenameAssistantConversation: jest.fn(),
  useDeleteAssistantConversation: jest.fn(),
  useAssistantFeedback: jest.fn()
}));

const mockAssistantQueries = jest.requireMock(
  '@/features/assistant/assistant-queries'
) as Record<string, jest.Mock>;

beforeAll(() => {
  notifyManager.setNotifyFunction((callback) => {
    act(callback);
  });
});

afterAll(() => {
  notifyManager.setNotifyFunction((callback) => {
    callback();
  });
});

describe('navigation journey', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mockClerkName.mockReturnValue(null);
    mockSearchParams = {};
    jest.clearAllMocks();
    mockAssistantQueries.useAssistantConsent.mockReturnValue({
      data: { status: 'enabled', version: 1 },
      error: null,
      isError: false
    });
    mockAssistantQueries.useAssistantAvailability.mockReturnValue({
      data: { status: 'available', remainingQuestions: 2 },
      error: null,
      isError: false
    });
    mockAssistantQueries.useAssistantInsights.mockReturnValue({ data: [] });
    mockAssistantQueries.useSetAssistantConsent.mockReturnValue({
      mutate: jest.fn()
    });
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
      mutate: jest.fn(),
      error: null
    });
    mockAssistantQueries.useAssistantConversations.mockReturnValue({
      data: { items: [], nextCursor: null, total: 0 },
      isLoading: false,
      isError: false
    });
    mockAssistantQueries.useAssistantConversation.mockReturnValue({
      data: {
        conversation: { id: 'conversation-1', title: 'Assistant', version: 1 },
        responses: { items: [], nextCursor: null, total: 0 }
      }
    });
    mockAssistantQueries.useAskAssistant.mockReturnValue({ mutate: jest.fn() });
    mockAssistantQueries.useRenameAssistantConversation.mockReturnValue({
      mutate: jest.fn()
    });
    mockAssistantQueries.useDeleteAssistantConversation.mockReturnValue({
      mutate: jest.fn()
    });
    mockAssistantQueries.useAssistantFeedback.mockReturnValue({
      mutate: jest.fn()
    });
  });

  it.each([
    [
      'en',
      '  Saved Person  ',
      'Provider Person',
      'Saved Person',
      's***@example.test'
    ],
    [
      'ar',
      'اسم محفوظ طويل — 李',
      'Provider Person',
      'اسم محفوظ طويل — 李',
      's***@example.test'
    ],
    ['en', ' ', 'Provider Person', 'Provider Person', null],
    ['en', '', null, 'Masarifi & Ratibi User', null],
    ['ar', '', null, 'مستخدم مصاريفي وراتبي', null]
  ] as const)(
    'shows public account copy in %s with saved name %s',
    (locale, name, provider, expected, googleAccount) => {
      changeLocale(locale);
      useAppShellStore.setState({
        session: {
          ...authenticatedSession,
          userId: 'user_fabricated_subject',
          method: 'google'
        }
      });
      mockClerkName.mockReturnValue(provider);
      renderWithQueryData(<MoreRoute />, [
        [settingsKeys.profile(), { ...publicProfile, name, googleAccount }]
      ]);
      expect(screen.getByText(expected)).toBeOnTheScreen();
      expect(
        screen.getByText(
          googleAccount ??
            (locale === 'ar'
              ? 'حساب مصاريفي وراتبي'
              : 'Masarifi & Ratibi account')
        )
      ).toBeOnTheScreen();
      expect(JSON.stringify(screen.toJSON())).not.toContain(
        'user_fabricated_subject'
      );
      expect(screen.queryByText('editable@example.test')).toBeNull();
      expect(screen.queryByText(/user(\.ar)?@masarifi\.app/)).toBeNull();
    }
  );

  it.each([
    ['ios', '/capture/ios'],
    ['android', '/tracking']
  ] as const)(
    'opens the tracking screen for %s from More',
    (platform, route) => {
      const platformOverride = jest.replaceProperty(Platform, 'OS', platform);
      const view = renderWithProviders(<MoreRoute />);
      try {
        fireEvent.press(
          screen.getByLabelText(translate('tracking.action.openTracking'))
        );
        expect(router.push).toHaveBeenLastCalledWith(route);
      } finally {
        view.unmount();
        platformOverride.restore();
      }
    }
  );

  it('keeps public fallbacks during a delayed profile read and after its failure', async () => {
    changeLocale('en');
    useAppShellStore.setState({
      session: {
        ...authenticatedSession,
        userId: 'user_fabricated_subject',
        method: 'google'
      }
    });
    let fail!: (error: Error) => void;
    jest.spyOn(settingsService, 'getProfile').mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      })
    );
    renderWithProviders(<MoreRoute />);
    expect(screen.getByText('Masarifi & Ratibi User')).toBeOnTheScreen();
    await act(async () => fail(new Error('offline')));
    expect(screen.getByText('Masarifi & Ratibi User')).toBeOnTheScreen();
    expect(screen.getByText('Masarifi & Ratibi account')).toBeOnTheScreen();
    expect(JSON.stringify(screen.toJSON())).not.toContain(
      'user_fabricated_subject'
    );
  });

  it('renders a complete Unicode character as the account initial', () => {
    changeLocale('en');
    useAppShellStore.setState({
      session: {
        ...authenticatedSession,
        userId: 'user_fabricated_subject',
        method: 'google'
      }
    });
    renderWithQueryData(<MoreRoute />, [
      [settingsKeys.profile(), { ...publicProfile, name: '𐐀 Person' }]
    ]);
    expect(screen.getByText('𐐀')).toBeOnTheScreen();
  });

  it('discards a late previous-owner profile after the identity cache is reset', async () => {
    changeLocale('en');
    useAppShellStore.setState({
      session: {
        ...authenticatedSession,
        userId: 'user_fabricated_subject',
        method: 'google'
      }
    });
    mockClerkName.mockReturnValue('Previous Provider');
    let finish!: (profile: UserProfile) => void;
    jest
      .spyOn(settingsService, 'getProfile')
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        })
      )
      .mockResolvedValue({ ...publicProfile, name: 'Next Person' });
    renderWithProviders(<MoreRoute />);
    expect(screen.getByText('Previous Provider')).toBeOnTheScreen();
    await act(async () => {
      await resetRuntimeIdentityData();
      useAppShellStore.setState({
        session: {
          ...authenticatedSession,
          userId: 'user_next_subject',
          method: 'google'
        }
      });
    });
    expect(screen.queryByText('Previous Provider')).toBeNull();
    await act(async () =>
      finish({ ...publicProfile, name: 'Previous Person' })
    );
    await waitFor(() =>
      expect(screen.getByText('Next Person')).toBeOnTheScreen()
    );
    expect(screen.queryByText('Previous Person')).toBeNull();
  });

  it('updates More and shared initials after a versioned profile edit through query invalidation', async () => {
    changeLocale('en');
    useAppShellStore.setState({
      session: {
        ...authenticatedSession,
        userId: 'user_fabricated_subject',
        method: 'google'
      }
    });
    let saved = publicProfile;
    jest
      .spyOn(settingsService, 'getProfile')
      .mockImplementation(async () => saved);
    jest
      .spyOn(settingsService, 'saveProfile')
      .mockImplementation(async (input, expectedVersion) => {
        if (expectedVersion !== saved.version)
          throw new Error('PROFILE_VERSION_CONFLICT');
        saved = { ...saved, ...input, version: saved.version + 1 };
        return { value: saved, affectedScopes: ['settings.profile'] };
      });
    renderWithProviders(
      <>
        <MoreRoute />
        <PrimaryShellHeader origin="/(tabs)/home">{null}</PrimaryShellHeader>
        <ProfileScreen />
      </>
    );
    await screen.findByDisplayValue('Saved Person');
    expect(screen.getByText('SP')).toBeOnTheScreen();
    fireEvent.changeText(
      screen.getByLabelText(translate('settings.profile.name')),
      'Edited Person'
    );
    fireEvent.press(screen.getByText(translate('settings.profile.save')));
    await screen.findByText('Edited Person');
    expect(await screen.findByText('EP')).toBeOnTheScreen();
    expect(screen.queryByText('Saved Person')).toBeNull();
  });

  it('renders every primary and representative secondary destination', async () => {
    const home = renderWithProviders(<HomeRoute />);
    expect(
      await screen.findByTestId('home-quick-action-accounts')
    ).toBeOnTheScreen();
    home.unmount();

    const transactions = renderWithProviders(<TransactionsRoute />);
    expect(
      await screen.findByText(translate('appShell.tabs.transactions'))
    ).toBeOnTheScreen();
    transactions.unmount();

    const add = renderWithProviders(<AddRoute />);
    expect(
      await screen.findByText(translate('coreFinance.form.addTitle'))
    ).toBeOnTheScreen();
    add.unmount();

    const reports = renderFocusedReportsTab();
    expect(
      screen.getByText(translate('reports.analytics.title'))
    ).toBeOnTheScreen();
    reports.unmount();

    const more = renderWithProviders(<MoreRoute />);
    for (const [label, route] of [
      [translate('appShell.shell.profile'), '/profile'],
      [translate('appShell.shell.security'), '/security/settings'],
      [translate('settings.profile.applicationOwner'), '/profile/application'],
      [
        translate('tracking.action.openTracking'),
        Platform.OS === 'ios' ? '/capture/ios' : '/tracking'
      ],
      [translate('appShell.shell.support'), '/support']
    ] as const) {
      const link = screen.getByLabelText(label);
      expect(link).toBeOnTheScreen();
      fireEvent.press(link);
      expect(router.push).toHaveBeenCalledWith(route);
    }
    more.unmount();

    const accounts = renderWithProviders(<AccountsRoute />);
    expect(
      await screen.findByLabelText(translate('coreFinance.accounts.add'))
    ).toBeOnTheScreen();
    accounts.unmount();

    const assistant = renderWithProviders(<AssistantRoute />);
    expect(
      screen.getByText(translateDynamic('assistant.hero.heading'))
    ).toBeOnTheScreen();
    expect(screen.getByPlaceholderText(translateDynamic('assistant.ask.placeholder'))).toBeOnTheScreen();
    expect(screen.queryByTestId('assistant-consent-modal')).toBeNull();
    assistant.unmount();
  });

  it('shows the reset entry and standard sheet immediately while owner state loads in the background', async () => {
    useAppShellStore.setState({ session: authenticatedSession });
    jest.spyOn(financialReset, 'financialResetRuntimeAvailable').mockReturnValue(true);
    let confirm!: () => void;
    jest.spyOn(financialReset, 'loadFinancialResetOperation').mockResolvedValue(null);
    const read = jest.spyOn(financialReset, 'fetchFinancialResetState').mockImplementation(() => new Promise(resolve => {
      confirm = () => resolve({ generation: 0, status: 'ready', resetAt: null, requestId: null });
    }));
    renderWithProviders(<MoreRoute />);
    const label = translate('financialReset.title');
    expect(screen.getByText(label)).toBeOnTheScreen();
    const links = screen.getAllByRole('link').map(link => link.props.accessibilityLabel);
    const tracking = links.indexOf(translate('tracking.action.openTracking'));
    expect(tracking).toBeGreaterThanOrEqual(0);
    const support = links.indexOf(translate('appShell.shell.support'));
    const reset = links.findIndex(link => link?.includes(label));
    expect(support).toBeGreaterThan(tracking);
    expect(reset).toBeGreaterThan(support);
    fireEvent.press(screen.getByLabelText(links[reset]));
    expect(screen.getByTestId('app-sheet-menu')).toBeOnTheScreen();
    expect(screen.getByText(translate('financialReset.confirmMessage'))).toBeOnTheScreen();
    const submit = screen.getByRole('button', { name: translate('financialReset.submit') });
    expect(submit).toBeDisabled();
    await act(async () => confirm());
    await waitFor(() => expect(submit).toBeEnabled());
    expect(read).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalledWith('/financial-reset');
  });

  it('makes More the directory for every relocated secondary destination', async () => {
    useAppShellStore.setState({ profilePromptDismissed: true });
    renderWithProviders(<MoreRoute />);

    for (const heading of [
      'appShell.more.financePlanning',
      'appShell.more.services',
      'appShell.more.accountSettings'
    ] as const) {
      expect(screen.getByText(translate(heading))).toBeOnTheScreen();
    }

    for (const [label, route] of [
      [translate('appShell.shell.accounts'), '/accounts'],
      [translate('coreFinance.action.categories'), '/categories'],
      [translate('planning.budgets.title'), '/budgets'],
      [translate('planning.salary.title'), '/salary'],
      [translate('planning.obligations.title'), '/obligations'],
      [translate('appShell.shell.assistant'), '/assistant'],
      [translate('appShell.shell.support'), '/support']
    ] as const) {
      const link = screen.getByLabelText(label);
      fireEvent.press(link);
      expect(router.push).toHaveBeenLastCalledWith(route);
    }

    expect(
      screen.queryByLabelText(translate('planning.savings.title'))
    ).toBeNull();
  });

  it('lets an authenticated user sign out from More', async () => {
    useAppShellStore.setState({ session: authenticatedSession });
    renderWithProviders(<MoreRoute />);

    await act(async () => {
      fireEvent.press(
        screen.getByRole('button', {
          name: translate('appShell.auth.signOut')
        })
      );
    });

    expect(useAppShellStore.getState().session?.status).toBe('signed_out');
    expect(router.replace).toHaveBeenCalledWith('/(public)/auth-pending');
  });

  it('keeps the client demo public profile separate from subscriptions', async () => {
    useAppShellStore.setState({ session: createClientDemoSession(Date.now()) });
    const more = renderWithProviders(<MoreRoute />);

    expect(screen.queryByText('client-demo')).toBeNull();
    expect(
      await screen.findByText(translate('appShell.more.defaultUserEmail'))
    ).toBeOnTheScreen();
    expect(
      screen.queryByLabelText(
        `client-demo, ${translate('appShell.more.planBasic')}`
      )
    ).toBeNull();
    expect(screen.queryByText(translate('appShell.more.planBasic'))).toBeNull();

    more.unmount();
    useAppShellStore.setState({ session: null });
  });

  it('updates mounted More labels immediately when the locale changes', () => {
    void usePreferenceStore.getState().setLocale('en');
    renderWithProviders(<MoreRoute />);
    expect(
      screen.getByText(translate('appShell.more.services', 'en'))
    ).toBeOnTheScreen();

    act(() => {
      void usePreferenceStore.getState().setLocale('ar');
    });

    expect(
      screen.getByText(translate('appShell.more.services', 'ar'))
    ).toBeOnTheScreen();
    expect(
      screen.queryByText(translate('appShell.more.services', 'en'))
    ).toBeNull();
  });

  it('maintains profile preferences without displaying progressive setup on More screen', () => {
    useAppShellStore.setState({ profilePromptDismissed: false });
    const visible = renderWithProviders(<MoreRoute />);

    expect(
      screen.queryByText(translate('appShell.shell.progressiveSetup'))
    ).toBeNull();
    visible.unmount();

    useAppShellStore.setState({ profilePromptDismissed: true });
    renderWithProviders(<MoreRoute />);

    expect(
      screen.queryByText(translate('appShell.shell.progressiveSetup'))
    ).toBeNull();
  });

  it('offers a safe return action when transactions opened from reports', async () => {
    mockSearchParams = { returnTo: '/(tabs)/reports' };
    renderWithProviders(<TransactionsRoute />);

    expect(
      await screen.findByText(translate('coreFinance.ledger.empty'))
    ).toBeOnTheScreen();
    fireEvent.press(
      await screen.findByLabelText(translate('appShell.navigation.back'))
    );
    expect(router.navigate).toHaveBeenCalledWith('/(tabs)/reports');
  });

  it('returns from Reports to its sanitized primary origin', () => {
    mockSearchParams = { returnTo: '/(tabs)/transactions' };
    renderFocusedReportsTab();

    fireEvent.press(
      screen.getByLabelText(translate('appShell.navigation.back'))
    );
    expect(router.navigate).toHaveBeenCalledWith('/(tabs)/transactions');
  });

  it('uses the Android tab and parent stack for known routes only', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const parent = {
      getState: () => ({ type: 'stack', routeNames: ['accounts', 'salary/index'] }),
      dispatch: jest.fn()
    };
    const tab = { dispatch: jest.fn(), getParent: () => parent };
    mockSearchParams = { returnTo: '/(tabs)/home' };
    const view = renderWithProviders(
      <NavigationContext.Provider value={tab as unknown as React.ContextType<typeof NavigationContext>}>
        <MoreRoute />
      </NavigationContext.Provider>
    );
    try {
      fireEvent.press(screen.getByLabelText(translate('appShell.shell.accounts')));
      expect(parent.dispatch).toHaveBeenCalledWith(StackActions.push('accounts', { screen: 'index' }));
      fireEvent.press(screen.getByLabelText(translate('planning.salary.title')));
      expect(parent.dispatch).toHaveBeenCalledWith(StackActions.push('salary/index'));
      fireEvent.press(screen.getByLabelText(translate('planning.budgets.title')));
      expect(router.push).toHaveBeenCalledWith('/budgets');
      fireEvent.press(screen.getByLabelText(translate('appShell.navigation.back')));
      expect(tab.dispatch).toHaveBeenCalledWith(TabActions.jumpTo('home'));
    } finally {
      view.unmount();
    }
  });

  it('returns from More to Home when the origin is missing or invalid', () => {
    mockSearchParams = { returnTo: '/not-approved' };
    renderWithProviders(<MoreRoute />);

    fireEvent.press(
      screen.getByLabelText(translate('appShell.navigation.back'))
    );
    expect(router.navigate).toHaveBeenCalledWith('/(tabs)/home');
  });

  it.each(['en', 'ar'] as const)(
    'opens notification preferences and Security Settings from More (%s)',
    (locale) => {
      changeLocale(locale);
      renderWithProviders(<MoreRoute />);
      const notificationsLink = screen.getByRole('link', {
        name: translate('appShell.shell.notifications')
      });
      fireEvent.press(notificationsLink);
      expect(router.push).toHaveBeenCalledWith('/notifications/preferences');
      const securityLink = screen.getByRole('link', {
        name: translate('appShell.shell.security')
      });
      expect(securityLink).toBeOnTheScreen();
      fireEvent.press(securityLink);
      expect(router.push).toHaveBeenCalledWith('/security/settings');
      expect(
        screen.getByRole('link', {
          name: translate('tracking.action.openTracking')
        })
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: translate('appShell.auth.signOut') })
      ).toBeTruthy();
    }
  );

  it('opens assistant from More and announces disabled and limit states', async () => {
    mockAssistantQueries.useAssistantConsent.mockReturnValue({
      data: { status: 'disabled', version: 2 },
      error: null,
      isError: false
    });
    const disabled = renderWithProviders(<MoreRoute />);
    const assistantDisabled = await screen.findByLabelText(
      `${translate('appShell.shell.assistant')} ${translate('appShell.shell.assistantDisabled')}`
    );
    fireEvent.press(assistantDisabled);
    expect(router.push).toHaveBeenCalledWith('/assistant');
    disabled.unmount();

    mockAssistantQueries.useAssistantConsent.mockReturnValue({
      data: { status: 'enabled', version: 2 },
      error: null,
      isError: false
    });
    mockAssistantQueries.useAssistantAvailability.mockReturnValue({
      data: { status: 'limit_reached', remainingQuestions: 0 },
      error: null,
      isError: false
    });
    renderWithProviders(<MoreRoute />);
    expect(
      await screen.findByLabelText(
        `${translate('appShell.shell.assistant')} ${translate('appShell.shell.assistantLimitReached')}`
      )
    ).toBeOnTheScreen();
  });
});
