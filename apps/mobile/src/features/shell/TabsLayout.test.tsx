import React from 'react';
import { Platform } from 'react-native';
import { TabActions } from '@react-navigation/native';
import { router } from 'expo-router';
import { fireEvent, render, screen } from '@testing-library/react-native';

import TabsLayout from '@app/(tabs)/_layout';

const mockDispatch = jest.fn();
let mockRouteName = 'home';

jest.mock('expo-router', () => ({
  router: { navigate: jest.fn() },
  Tabs: Object.assign(
    ({
      tabBar
    }: {
      tabBar: (props: {
        navigation: { dispatch: typeof mockDispatch };
        state: { index: number; routeNames: string[] };
      }) => React.ReactNode;
    }) => {
      const routeNames = ['home', 'transactions', 'add', 'reports', 'more'];
      return (
        <>
          {tabBar({
            navigation: { dispatch: mockDispatch },
            state: { index: routeNames.indexOf(mockRouteName), routeNames }
          })}
        </>
      );
    },
    { Screen: () => null }
  )
}));

jest.mock('./ProtectedRouteGate', () => ({
  ProtectedRouteGate: ({ children }: { children: React.ReactNode }) => children
}));

it('shows the primary tab bar only on primary destinations', () => {
  mockRouteName = 'home';
  const rendered = render(<TabsLayout />);
  expect(screen.getByTestId('app-tabs')).toBeTruthy();

  mockRouteName = 'reports';
  rendered.rerender(<TabsLayout />);
  expect(screen.queryByTestId('app-tabs')).toBeNull();

  mockRouteName = 'more';
  rendered.rerender(<TabsLayout />);
  expect(screen.queryByTestId('app-tabs')).toBeNull();
});

it('switches sibling tabs locally and keeps the assistant on the root stack', () => {
  mockRouteName = 'home';
  const view = render(<TabsLayout />);
  fireEvent.press(screen.getAllByRole('tab')[2]);
  expect(mockDispatch).toHaveBeenCalledWith(TabActions.jumpTo('transactions'));
  mockRouteName = 'transactions';
  view.rerender(<TabsLayout />);
  fireEvent.press(screen.getAllByRole('tab')[0]);
  expect(mockDispatch).toHaveBeenLastCalledWith(TabActions.jumpTo('home'));
  expect(router.navigate).not.toHaveBeenCalled();
  fireEvent.press(screen.getAllByRole('tab')[1]);
  expect(router.navigate).toHaveBeenCalledWith('/assistant');
});

it('keeps Android tabs out of touch and accessibility while More is displayed', () => {
  const os = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    mockRouteName = 'more';
    const view = render(<TabsLayout />);
    const hidden = view.UNSAFE_getByProps({ importantForAccessibility: 'no-hide-descendants' });
    expect(hidden.props.pointerEvents).toBe('none');
    expect(hidden.props.style).toMatchObject({ opacity: 0, position: 'absolute' });
    expect(screen.queryByRole('tab')).toBeNull();
    mockRouteName = 'home';
    view.rerender(<TabsLayout />);
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(view.UNSAFE_getByProps({ importantForAccessibility: 'auto', pointerEvents: 'auto' })).toBeTruthy();
  } finally {
    os.restore();
  }
});
