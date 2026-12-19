import React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';
import { readRecoveryNetwork } from '@/services/platform/read-recovery-network';

import RootLayout from '@app/_layout';
import AccountsLayout from '@app/accounts/_layout';
import AssistantLayout from '@app/assistant/_layout';
import ProfileLayout from '@app/profile/_layout';
import SecurityLayout from '@app/security/_layout';
import { useAppShellStore } from '@/state/app-shell';

const mockStack = jest.fn((_props: unknown) => null);
const mockShellRender = jest.fn();
const mockPrivacyProps = jest.fn();
let mockFocused = true;
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => mockFocused
}));
let mockFontsReady = true;
let mockPathname = '/(public)/legal';
const mockPathListeners = new Set<() => void>();

jest.mock('expo-router', () => ({
  Stack: (props: unknown) => mockStack(props),
  usePathname: () => {
    const React = jest.requireActual('react');
    return React.useSyncExternalStore(
      (listener: () => void) => {
        mockPathListeners.add(listener);
        return () => mockPathListeners.delete(listener);
      },
      () => mockPathname
    );
  }
}));

jest.mock('@/design-system/typography', () => ({
  ...jest.requireActual('@/design-system/typography'),
  FontGate: ({ children }: { children: React.ReactNode }) =>
    mockFontsReady ? <>{children}</> : null
}));

jest.mock('@/services/platform/read-recovery-network', () => ({
  readRecoveryNetwork: {
    available: false,
    isOnline: jest.fn(async () => false)
  }
}));

jest.mock('@/state/FoundationProviders', () => {
  const { SafeAreaInsetsContext } = jest.requireActual('react-native-safe-area-context');
  const { QueryClient, QueryClientProvider } = jest.requireActual(
    '@tanstack/react-query'
  );
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity, retry: false } }
  });
  return {
    FoundationProviders: ({ children }: { children: React.ReactNode }) => (
      <SafeAreaInsetsContext.Provider value={{ top: 20, right: 0, bottom: 0, left: 0 }}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </SafeAreaInsetsContext.Provider>
    )
  };
});

jest.mock('@/state/AppShellProvider', () => ({
  AppShellHydrationProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  AppShellProvider: ({ children }: { children: React.ReactNode }) => {
    mockShellRender();
    return <>{children}</>;
  }
}));

jest.mock('@/features/security/AppPrivacyGate', () => ({
  AppPrivacyGate: ({ children, ...props }: { children: React.ReactNode }) => {
    mockPrivacyProps(props);
    return <>{children}</>;
  }
}));

jest.mock('@/features/shell/ProtectedRouteGate', () => ({
  NotificationResponseRuntime: () => null,
  RouteAccessProvider: ({ children }: React.PropsWithChildren) => <>{children}</>,
  ProtectedRouteGate: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  )
}));

describe('RootLayout navigation chrome', () => {
  beforeEach(() => {
    mockStack.mockClear();
    mockShellRender.mockClear();
    mockPrivacyProps.mockClear();
    mockFontsReady = true;
    readRecoveryNetwork.available = false;
    mockPathname = '/(public)/legal';
  });

  it('shows the real root connectivity dialog before fonts or protected routes can mount', async () => {
    const previousState = AppState.currentState;
    AppState.currentState = 'active';
    readRecoveryNetwork.available = true;
    mockFontsReady = false;
    try {
      render(<RootLayout />);
      await act(async () => {});
      expect(screen.getByRole('alert')).toHaveTextContent(
        /أنت غير متصل بالإنترنت/
      );
      expect(mockStack).not.toHaveBeenCalled();
    } finally {
      AppState.currentState = previousState;
    }
  });

  it('updates route privacy without rerendering the global shell', () => {
    useAppShellStore.setState({
      privacyLock: {
        enabled: true,
        autoLockDuration: 'immediate',
        appLockStatus: 'locked'
      } as never
    });
    render(<RootLayout />);
    expect(mockPrivacyProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ immediate: true, locked: true })
    );
    const initialRenders = mockShellRender.mock.calls.length;
    const stacks = mockStack.mock.calls.length;
    act(() => {
      mockPathname = '/security/unlock';
      mockPathListeners.forEach((listener) => listener());
    });
    expect(mockShellRender).toHaveBeenCalledTimes(initialRenders);
    expect(mockStack).toHaveBeenCalledTimes(stacks);
    expect(mockPrivacyProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ immediate: false, locked: false })
    );
    act(() => useAppShellStore.setState({ privacyLock: null }));
  });

  it.each(['android', 'ios'] as const)('keeps the %s transition policy on the root stack', (os) => {
    const platform = jest.replaceProperty(Platform, 'OS', os);
    try {
      render(<RootLayout />);
      const props = mockStack.mock.calls.at(-1)?.[0] as {
        screenOptions: (args: { route: { name: string } }) => {
          animation?: string;
          presentation?: string;
          contentStyle: { backgroundColor: string };
          headerShown: boolean;
        };
      };
      const overviews = ['accounts', 'categories', 'budgets/index', 'salary/index', 'obligations/index'];
      for (const name of [...overviews, 'obligations/new', 'security/unlock', '(tabs)']) {
        const options = props.screenOptions({ route: { name } });
        expect(options.headerShown).toBe(false);
        expect(options.animation).toBe(os === 'android' ? 'none' : undefined);
        expect(options.presentation).toBe(
          os === 'android' && overviews.includes(name) ? 'transparentModal' : undefined
        );
        expect(options.contentStyle.backgroundColor).toMatch(/^#[a-f0-9]{6}$/i);
      }
    } finally {
      platform.restore();
    }
  });

  it('blocks touch and accessibility behind an Android overview until return', () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      render(<RootLayout />);
      const props = mockStack.mock.calls.at(-1)?.[0] as {
        screenLayout: (args: { route: { name: string }; children: null }) => React.ReactElement;
      };
      const tab = () => props.screenLayout({ route: { name: '(tabs)' }, children: null });
      mockFocused = false;
      const view = render(tab());
      const hidden = view.UNSAFE_getByProps({ importantForAccessibility: 'no-hide-descendants' });
      expect(hidden.props.pointerEvents).toBe('none');
      expect(hidden.props.style.opacity).toBe(0);
      mockFocused = true;
      view.rerender(tab());
      const active = view.UNSAFE_getByProps({ importantForAccessibility: 'auto' });
      expect(active.props.pointerEvents).toBe('auto');
      expect(active.props.style.opacity).toBe(1);
    } finally {
      mockFocused = true;
      platform.restore();
    }
  });

  it('does not expose Expo route group names as screen headers', () => {
    render(<RootLayout />);
    const props = mockStack.mock.calls.at(-1)?.[0] as {
      screenOptions: (args: { route: { name: string } }) => { headerShown: boolean };
    };
    expect(props.screenOptions({ route: { name: '(public)' } }).headerShown).toBe(false);
  });

  it('allows the data-free update page while retaining the financial privacy lock', () => {
    useAppShellStore.setState({
      privacyLock: {
        enabled: true,
        autoLockDuration: 'immediate',
        appLockStatus: 'locked'
      } as never
    });
    mockPathname = '/app-update';
    render(<RootLayout />);
    expect(mockPrivacyProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ immediate: false, locked: false })
    );
    expect(useAppShellStore.getState().privacyLock?.appLockStatus).toBe(
      'locked'
    );
    act(() => {
      mockPathname = '/accounts';
      mockPathListeners.forEach((listener) => listener());
    });
    expect(mockPrivacyProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ immediate: true, locked: true })
    );
    act(() => useAppShellStore.setState({ privacyLock: null }));
  });

  it.each([
    ['accounts', AccountsLayout],
    ['assistant', AssistantLayout],
    ['profile', ProfileLayout],
    ['security', SecurityLayout]
  ])(
    'does not expose nested %s route filenames as headers',
    (_name, Layout) => {
      render(<Layout />);

      expect(mockStack).toHaveBeenCalledWith(
        expect.objectContaining({
          screenOptions: { headerShown: false }
        })
      );
    }
  );
});
