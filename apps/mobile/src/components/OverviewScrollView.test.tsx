import React from 'react';
import { Platform, ScrollView, Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { OverviewScrollView, renderOverviewScroll } from './OverviewScrollView';

afterEach(() => jest.restoreAllMocks());

it('forwards list events and shows the native indicator on the first Android drag', () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const onScrollBeginDrag = jest.fn();
  const view = render(renderOverviewScroll({
    onScrollBeginDrag,
    children: <Text>Account</Text>
  }));
  const scroll = () => view.UNSAFE_getByType(ScrollView);
  expect(scroll().props.showsVerticalScrollIndicator).toBe(false);
  const event = { nativeEvent: { contentOffset: { x: 0, y: 1 } } };
  fireEvent(scroll(), 'scrollBeginDrag', event);
  expect(scroll().props.showsVerticalScrollIndicator).toBe(true);
  fireEvent(scroll(), 'scrollBeginDrag', event);
  expect(onScrollBeginDrag).toHaveBeenCalledTimes(2);
  expect(onScrollBeginDrag).toHaveBeenCalledWith(event);
  expect(view.getByText('Account')).toBeOnTheScreen();
});

it('leaves the indicator visible on iOS and honors an explicit opt-out', () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const view = render(<OverviewScrollView />);
  expect(view.UNSAFE_getByType(ScrollView).props.showsVerticalScrollIndicator).toBe(true);
  view.rerender(<OverviewScrollView showsVerticalScrollIndicator={false} />);
  expect(view.UNSAFE_getByType(ScrollView).props.showsVerticalScrollIndicator).toBe(false);
});
