import React from 'react';
import { Dimensions, Keyboard, StyleSheet, Text } from 'react-native';
import { act } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { PlanningScreen } from './PlanningScaffold';

type KeyboardListener = (event: { endCoordinates: { screenY: number; height: number } }) => void;

it('lifts the pinned footer to the top of the keyboard and drops it on hide', () => {
  const listeners = new Map<string, KeyboardListener>();
  const addListener = jest
    .spyOn(Keyboard, 'addListener')
    .mockImplementation((event, callback) => {
      listeners.set(event, callback as unknown as KeyboardListener);
      return { remove: jest.fn() } as never;
    });
  const screen = jest
    .spyOn(Dimensions, 'get')
    .mockReturnValue({ width: 393, height: 900, scale: 2.75, fontScale: 1 });
  try {
    const view = renderWithProviders(
      <PlanningScreen titleKey="planning.obligations.title" footer={<Text>Pay</Text>}>
        <Text>Body</Text>
      </PlanningScreen>
    );
    const frame = () =>
      StyleSheet.flatten(view.getByTestId('planning-screen-frame').props.style);
    const show = listeners.get('keyboardDidShow') ?? listeners.get('keyboardWillShow');
    // The test safe area has no bottom inset, so the root bottom is the screen bottom.
    act(() => show!({ endCoordinates: { screenY: 600, height: 250 } }));
    expect(frame().paddingBottom).toBe(300);
    const hide = listeners.get('keyboardDidHide') ?? listeners.get('keyboardWillHide');
    act(() => hide!({ endCoordinates: { screenY: 900, height: 0 } }));
    expect(frame().paddingBottom).toBeUndefined();
  } finally {
    addListener.mockRestore();
    screen.mockRestore();
  }
});
