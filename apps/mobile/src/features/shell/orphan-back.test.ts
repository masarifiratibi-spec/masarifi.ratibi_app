import { BackHandler, Platform } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { router } from 'expo-router';

import { shouldReturnHomeOnBack, useOrphanBackToHome } from './orphan-back';

jest.mock('expo-router', () => ({
  router: { canGoBack: jest.fn(), replace: jest.fn() }
}));

describe('shouldReturnHomeOnBack', () => {
  it('returns orphan app screens to home', () => {
    for (const path of ['/accounts', '/obligations/abc', '/salary', '/budgets']) {
      expect(shouldReturnHomeOnBack(path)).toBe(true);
    }
  });

  it('keeps the system behaviour on roots, lock and own flows', () => {
    for (const path of [
      '/',
      '/home',
      '/welcome',
      '/profile-setup',
      '/tracking-intro',
      '/security/unlock',
      '/app-update'
    ]) {
      expect(shouldReturnHomeOnBack(path)).toBe(false);
    }
  });
});

describe('useOrphanBackToHome', () => {
  const originalOs = Platform.OS;
  let handler: (() => boolean) | undefined;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, cb) => {
      handler = cb as () => boolean;
      return { remove: jest.fn() };
    });
    jest.mocked(router.replace).mockClear();
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    jest.restoreAllMocks();
  });

  it('opens home when an orphan screen has nothing to go back to', () => {
    jest.mocked(router.canGoBack).mockReturnValue(false);
    renderHook(() => useOrphanBackToHome('/accounts'));
    expect(handler?.()).toBe(true);
    expect(router.replace).toHaveBeenCalledWith('/(tabs)/home');
  });

  it('leaves normal back navigation to the navigator', () => {
    jest.mocked(router.canGoBack).mockReturnValue(true);
    renderHook(() => useOrphanBackToHome('/accounts'));
    expect(handler?.()).toBe(false);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('lets home close the app as usual', () => {
    jest.mocked(router.canGoBack).mockReturnValue(false);
    renderHook(() => useOrphanBackToHome('/home'));
    expect(handler?.()).toBe(false);
    expect(router.replace).not.toHaveBeenCalled();
  });
});
