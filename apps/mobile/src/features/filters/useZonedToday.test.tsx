import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useZonedToday } from './useZonedToday';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('skips same-day resume renders and catches up after a suspended midnight', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-17T20:59:00Z'));
  const listen = jest.spyOn(AppState, 'addEventListener');
  const rendered = jest.fn();
  const view = renderHook(() => {
    rendered();
    return useZonedToday('Asia/Riyadh');
  });
  const resume = listen.mock.calls.find(([event]) => event === 'change')![1] as
    (status: AppStateStatus) => void;
  expect(view.result.current).toBe('2026-12-17');
  rendered.mockClear();
  jest.setSystemTime(new Date('2026-12-17T20:59:30Z'));
  act(() => resume('active'));
  expect(rendered).not.toHaveBeenCalled();
  jest.setSystemTime(new Date('2026-12-17T21:00:01Z'));
  act(() => resume('active'));
  expect(view.result.current).toBe('2026-12-18');
  view.unmount();
});

it('advances at local midnight without waiting for a resume event', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-31T20:59:59Z'));
  const view = renderHook(() => useZonedToday('Asia/Riyadh'));
  act(() => { jest.advanceTimersByTime(1001); });
  expect(view.result.current).toBe('2027-01-01');
  view.unmount();
});
