import React from 'react';
import { Platform } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { renderHook } from '@testing-library/react-native';
import { router } from 'expo-router';
import { useOverviewBack } from './useOverviewBack';

jest.mock('expo-router', () => ({
  router: { canGoBack: jest.fn(), back: jest.fn() }
}));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it.each([
  ['android', true, true, 'local'],
  ['android', false, true, 'router'],
  ['android', false, false, 'fallback'],
  ['ios', true, true, 'router']
] as const)('uses one back action on %s with local=%s and router=%s', (os, local, history, expected) => {
  jest.replaceProperty(Platform, 'OS', os);
  const goBack = jest.fn();
  const fallback = jest.fn();
  jest.mocked(router.canGoBack).mockReturnValue(history);
  const navigation = { canGoBack: () => local, goBack };
  const { result } = renderHook(() => useOverviewBack(fallback), {
    wrapper: ({ children }: React.PropsWithChildren) => (
      <NavigationContext.Provider value={navigation as unknown as React.ContextType<typeof NavigationContext>}>
        {children}
      </NavigationContext.Provider>
    )
  });
  result.current();
  expect(goBack).toHaveBeenCalledTimes(expected === 'local' ? 1 : 0);
  expect(router.back).toHaveBeenCalledTimes(expected === 'router' ? 1 : 0);
  expect(fallback).toHaveBeenCalledTimes(expected === 'fallback' ? 1 : 0);
});

it('keeps one handler and uses the active route after a preload', () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.mocked(router.canGoBack).mockReturnValue(false);
  const initial = { canGoBack: () => false, goBack: jest.fn() };
  const active = { canGoBack: () => true, goBack: jest.fn() };
  let navigation = initial;
  const { result, rerender } = renderHook((fallback: () => void) => useOverviewBack(fallback), {
    initialProps: jest.fn() as () => void,
    wrapper: ({ children }: React.PropsWithChildren) => (
      <NavigationContext.Provider value={navigation as unknown as React.ContextType<typeof NavigationContext>}>
        {children}
      </NavigationContext.Provider>
    )
  });
  const press = result.current;
  navigation = active;
  const fallback = jest.fn();
  rerender(fallback);
  expect(result.current).toBe(press);
  press();
  expect(active.goBack).toHaveBeenCalledTimes(1);
  expect(initial.goBack).not.toHaveBeenCalled();
  expect(fallback).not.toHaveBeenCalled();
  navigation = initial;
  rerender(fallback);
  press();
  expect(fallback).toHaveBeenCalledTimes(1);
});

it.each([
  ['stack', 1, 0],
  ['stack', 0, 1],
  ['tab', 1, 1]
] as const)('checks parent history only when needed for %s at %i', (type, index, checks) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const navigation = {
    getState: () => ({ type, index }),
    canGoBack: jest.fn(() => true),
    goBack: jest.fn()
  };
  const { result } = renderHook(() => useOverviewBack(jest.fn()), {
    wrapper: ({ children }: React.PropsWithChildren) => (
      <NavigationContext.Provider value={navigation as unknown as React.ContextType<typeof NavigationContext>}>
        {children}
      </NavigationContext.Provider>
    )
  });
  result.current();
  expect(navigation.canGoBack).toHaveBeenCalledTimes(checks);
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  expect(router.back).not.toHaveBeenCalled();
});
