import { act, renderHook } from '@testing-library/react-native';
import { Keyboard, Platform, TextInput, type KeyboardEvent, type ScrollView } from 'react-native';
import { useKeyboardAwareScroll } from './useKeyboardAwareScroll';

it.each(['android','ios'] as const)('ignores a sheet field and cancels a pending reveal on %s', os => {
  const previous = Platform.OS;
  Platform.OS = os;
  jest.useFakeTimers();
  const events = new Map<string, (event: KeyboardEvent) => void>();
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, listener) => {
    events.set(name, listener);
    return { remove: jest.fn() } as unknown as ReturnType<typeof Keyboard.addListener>;
  });
  let belongs = false;
  const field = {
    measureLayout: (_parent: unknown, success: () => void) => { if (belongs) success(); },
    measureInWindow: (success: (...coords: number[]) => void) => success(0, 600, 100, 60)
  };
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as unknown as TextInput);
  const view = renderHook(() => useKeyboardAwareScroll());
  const scrollTo = jest.fn();
  view.result.current.scrollRef.current = { getNativeScrollRef: () => ({}), scrollTo } as unknown as ScrollView;
  const event = { endCoordinates: { height: 320, screenY: 450 } } as KeyboardEvent;
  const prefix = os === 'ios' ? 'keyboardWill' : 'keyboardDid';
  const emit = (action: string) => act(() => events.get(prefix + action)!(event));
  try {
    emit('Show');
    act(() => jest.runOnlyPendingTimers());
    expect(view.result.current.keyboardInset).toBe(0);
    expect(scrollTo).not.toHaveBeenCalled();
    belongs = true;
    emit('Show');
    emit('Hide');
    act(() => jest.runOnlyPendingTimers());
    expect(scrollTo).not.toHaveBeenCalled();
    emit('Show');
    act(() => jest.runOnlyPendingTimers());
    expect(scrollTo).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    Platform.OS = previous;
    jest.restoreAllMocks();
    jest.useRealTimers();
  }
});
