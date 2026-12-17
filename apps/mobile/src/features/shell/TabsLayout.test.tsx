import React from 'react';
import { router } from 'expo-router';
import { fireEvent, render, screen } from '@testing-library/react-native';

import TabsLayout from '@app/(tabs)/_layout';

const mockJumpTo = jest.fn();
let mockRouteName = 'home';

jest.mock('expo-router', () => ({
  router: { navigate: jest.fn() },
  Tabs: Object.assign(
    ({
      tabBar
    }: {
      tabBar: (props: {
        navigation: { jumpTo: typeof mockJumpTo };
        state: { index: number; routeNames: string[] };
      }) => React.ReactNode;
    }) => {
      const routeNames = ['home', 'transactions', 'add', 'reports', 'more'];
      return (
        <>
          {tabBar({
            navigation: { jumpTo: mockJumpTo },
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
  expect(mockJumpTo).toHaveBeenCalledWith('transactions');
  mockRouteName = 'transactions';
  view.rerender(<TabsLayout />);
  fireEvent.press(screen.getAllByRole('tab')[0]);
  expect(mockJumpTo).toHaveBeenLastCalledWith('home');
  expect(router.navigate).not.toHaveBeenCalled();
  fireEvent.press(screen.getAllByRole('tab')[1]);
  expect(router.navigate).toHaveBeenCalledWith('/assistant');
});
