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
