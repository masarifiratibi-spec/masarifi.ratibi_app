import React from 'react';
import { AppState, Platform } from 'react-native';
import { act, render } from '@testing-library/react-native';

import { WarmTransactionTab } from './WarmTransactionTab';

const idle = global.requestIdleCallback;
const cancel = global.cancelIdleCallback;
const originalState = AppState.currentState;
let mockVisible = true;
jest.mock('@/design-system/components/feedback/StartupLoadingBoundary', () => ({
  useStartupContentVisible: () => mockVisible
}));

const navigation = { isFocused: jest.fn(() => true), preload: jest.fn() };
beforeEach(() => {
  jest.useFakeTimers();
  global.requestIdleCallback = (callback) => {
    callback({ didTimeout: false, timeRemaining: () => 20 });
    return 1;
  };
  global.cancelIdleCallback = jest.fn();
  mockVisible = true;
  jest.replaceProperty(Platform, 'OS', 'android');
  AppState.currentState = 'active';
  navigation.isFocused.mockReturnValue(true);
  navigation.preload.mockClear();
});
afterEach(() => {
  AppState.currentState = originalState;
  global.requestIdleCallback = idle;
  global.cancelIdleCallback = cancel;
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const advance = () => act(() => { jest.advanceTimersByTime(4000); });

it('waits for visible Home and an idle callback before preloading once', () => {
  mockVisible = false;
  const view = render(<WarmTransactionTab initialHome navigation={navigation} />);
  advance();
  advance();
  expect(navigation.preload).not.toHaveBeenCalled();
  mockVisible = true;
  view.rerender(<WarmTransactionTab initialHome navigation={navigation} />);
  expect(navigation.preload).not.toHaveBeenCalled();
  advance();
  expect(navigation.preload).toHaveBeenCalledWith('transactions');
  advance();
  expect(navigation.preload.mock.calls).toEqual([['transactions'], ['reports']]);
  advance();
  expect(navigation.preload.mock.calls).toEqual([['transactions'], ['reports'], ['more']]);
  advance();
  expect(navigation.preload).toHaveBeenCalledTimes(3);
});

it('cancels when the user navigates away before the idle period', () => {
  const view = render(<WarmTransactionTab initialHome navigation={navigation} />);
  view.rerender(<WarmTransactionTab initialHome={false} navigation={navigation} />);
  view.rerender(<WarmTransactionTab initialHome navigation={navigation} />);
  advance();
  advance();
  expect(navigation.preload).not.toHaveBeenCalled();
});

it.each(['background', 'ios', 'covered', 'deep link'])('skips %s', (reason) => {
  if (reason === 'background') AppState.currentState = 'background';
  if (reason === 'ios') jest.replaceProperty(Platform, 'OS', 'ios');
  if (reason === 'covered') navigation.isFocused.mockReturnValue(false);
  render(<WarmTransactionTab initialHome={reason !== 'deep link'} navigation={navigation} />);
  advance();
  advance();
  expect(navigation.preload).not.toHaveBeenCalled();
});

it('skips More if the user leaves after the reports preload', () => {
  const view = render(<WarmTransactionTab initialHome navigation={navigation} />);
  advance();
  advance();
  view.rerender(<WarmTransactionTab initialHome={false} navigation={navigation} />);
  view.rerender(<WarmTransactionTab initialHome navigation={navigation} />);
  advance();
  advance();
  advance();
  expect(navigation.preload.mock.calls).toEqual([['transactions'], ['reports']]);
});
