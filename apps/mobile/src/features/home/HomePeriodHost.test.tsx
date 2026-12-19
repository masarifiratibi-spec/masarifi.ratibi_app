import React, { useContext } from 'react';
import { AppState, BackHandler, Button, Platform } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import * as periods from '@/features/filters/date-period';
import { todayPeriod } from '@/features/filters/date-period';
import { HomePeriodHost, OpenHomeAccounts, OpenHomePeriod } from './HomePeriodHost';

const apply = jest.fn();
function Trigger() {
  const [period] = React.useState(() => todayPeriod());
  const open = useContext(OpenHomePeriod);
  return (
    <Button
      testID="open-period"
      title="Period"
      onPress={() =>
        open?.({
          period,
          onApply: apply
        })
      }
    />
  );
}

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  apply.mockClear();
});
afterEach(() => jest.restoreAllMocks());

it('blocks the tabs, applies a choice once and restores access', () => {
  renderWithProviders(
    <HomePeriodHost isHome>
      <Trigger />
    </HomePeriodHost>
  );
  fireEvent.press(screen.getByTestId('open-period'));
  const tabs = screen.getByTestId('period-host-tabs', {
    includeHiddenElements: true
  });
  expect(tabs.props.pointerEvents).toBe('none');
  expect(tabs.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(screen.queryByTestId('app-sheet-modal')).toBeNull();
  fireEvent.press(screen.getByTestId('date-period-option-yesterday'));
  expect(apply).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('home-period-overlay')).toBeNull();
  expect(screen.getByTestId('period-host-tabs').props.pointerEvents).toBe(
    'auto'
  );
});

it('dismisses on hardware back without saving a custom range', () => {
  const listener = jest.spyOn(BackHandler, 'addEventListener');
  renderWithProviders(
    <HomePeriodHost isHome>
      <Trigger />
    </HomePeriodHost>
  );
  fireEvent.press(screen.getByTestId('open-period'));
  fireEvent.press(screen.getByTestId('date-period-option-custom'));
  const back = listener.mock.calls.at(-1)![1];
  act(() => {
    expect(back()).toBe(true);
  });
  expect(screen.queryByTestId('home-period-overlay')).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});

it('does not restore a dismissed sheet on a route change', () => {
  function Tabs() {
    const [home, setHome] = React.useState(true);
    return (
      <>
        <Button title="Switch" testID="switch" onPress={() => setHome(!home)} />
        <HomePeriodHost isHome={home}>
          <Trigger />
        </HomePeriodHost>
      </>
    );
  }
  renderWithProviders(<Tabs />);
  fireEvent.press(screen.getByTestId('open-period'));
  expect(screen.getByTestId('home-period-overlay')).toBeTruthy();
  fireEvent.press(screen.getByTestId('switch'));
  fireEvent.press(screen.getByTestId('switch'));
  expect(screen.queryByTestId('home-period-overlay')).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});

it('reuses only same-day preset rows and refreshes after midnight', () => {
  const time = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 17, 12));
  const presets = jest.spyOn(periods, 'yesterdayPeriod');
  renderWithProviders(<HomePeriodHost isHome><Trigger /></HomePeriodHost>);
  const open = () => fireEvent.press(screen.getByTestId('open-period'));
  const close = () => fireEvent.press(screen.getByTestId('app-sheet-backdrop', { includeHiddenElements: true }));
  open();
  const initial = presets.mock.calls.length;
  expect(initial).toBeGreaterThan(0);
  close();
  expect(screen.queryByTestId('date-period-option-today')).toBeNull();
  open();
  expect(presets).toHaveBeenCalledTimes(initial);
  close();
  time.mockReturnValue(Date.UTC(2026, 11, 18, 12));
  open();
  expect(presets.mock.calls.length).toBeGreaterThan(initial);
  expect(apply).not.toHaveBeenCalled();
});

it('keeps the period hidden and unmounts the inline account list on back', () => {
  const listener = jest.spyOn(BackHandler, 'addEventListener');
  function Accounts() {
    const open = useContext(OpenHomeAccounts);
    return <Button testID="open-accounts" title="Accounts" onPress={() => open?.()} />;
  }
  renderWithProviders(
    <HomePeriodHost isHome>
      <Trigger />
      <Accounts />
    </HomePeriodHost>
  );
  fireEvent.press(screen.getByTestId('open-period'));
  act(() => { listener.mock.calls.at(-1)![1](); });
  fireEvent.press(screen.getByTestId('open-accounts'));
  expect(screen.queryByTestId('app-sheet-modal')).toBeNull();
  expect(screen.getByTestId('account-scope-sheet')).toBeTruthy();
  expect(screen.queryByTestId('date-period-option-today')).toBeNull();
  expect(screen.queryByTestId('open-period')).toBeNull();
  act(() => { listener.mock.calls.at(-1)![1](); });
  expect(screen.queryByTestId('account-scope-sheet', { includeHiddenElements: true })).toBeNull();
  expect(screen.getByTestId('open-period')).toBeTruthy();
});

it('prepares presets without taking focus or replacing an active custom draft', () => {
  let prepare!: () => void;
  function Warm() {
    const open = useContext(OpenHomePeriod);
    prepare = () => open?.({ period: todayPeriod(), onApply: apply }, true);
    return null;
  }
  renderWithProviders(<HomePeriodHost isHome><Warm /><Trigger /></HomePeriodHost>);
  act(prepare);
  expect(screen.getByTestId('period-host-tabs').props.renderToHardwareTextureAndroid).not.toBe(true);
  expect(screen.getByTestId('period-host-tabs').props.pointerEvents).toBe('auto');
  expect(screen.queryByTestId('date-period-option-today')).toBeNull();
  expect(screen.getByTestId('date-period-option-today', { includeHiddenElements: true })).toBeTruthy();
  fireEvent.press(screen.getByTestId('open-period'));
  fireEvent.press(screen.getByTestId('date-period-option-custom'));
  act(prepare);
  expect(screen.queryByTestId('date-period-option-today')).toBeNull();
  expect(screen.getByTestId('home-period-overlay')).toBeTruthy();
  expect(apply).not.toHaveBeenCalled();
});

it('keeps cached presets offscreen and inaccessible between taps', () => {
  renderWithProviders(<HomePeriodHost isHome><Trigger /></HomePeriodHost>);
  const open = () => fireEvent.press(screen.getByTestId('open-period'));
  open();
  fireEvent.press(screen.getByTestId('app-sheet-backdrop', { includeHiddenElements: true }));
  const hidden = screen.getByTestId('home-period-overlay', { includeHiddenElements: true });
  expect(hidden).toHaveStyle({ transform: [{ translateY: '100%' }] });
  expect(hidden.props.pointerEvents).toBe('none');
  expect(hidden.props.importantForAccessibility).toBe('no-hide-descendants');
  open();
  expect(screen.getByTestId('home-period-overlay').props.pointerEvents).toBe('auto');
  fireEvent.press(screen.getByTestId('date-period-option-today'));
  expect(apply).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('open-period')).toBeTruthy();
});

it('keeps the tapped callback when idle preparation races the first opening', () => {
  const stale = jest.fn();
  function Race() {
    const present = useContext(OpenHomePeriod);
    return (
      <Button testID="race" title="Open" onPress={() => {
        present?.({ period: todayPeriod(), onApply: stale }, true);
        present?.({ period: todayPeriod(), onApply: apply });
        present?.({ period: todayPeriod(), onApply: stale }, true);
      }} />
    );
  }
  renderWithProviders(<HomePeriodHost isHome><Race /></HomePeriodHost>);
  fireEvent.press(screen.getByTestId('race'));
  fireEvent.press(screen.getByTestId('date-period-option-today'));
  expect(apply).toHaveBeenCalledTimes(1);
  expect(stale).not.toHaveBeenCalled();
  expect(screen.getByTestId('race')).toBeTruthy();
});

it('prepares an inaccessible account list and discards it after the first use', () => {
  jest.useFakeTimers();
  const request = global.requestIdleCallback;
  const cancel = global.cancelIdleCallback;
  const previous = AppState.currentState;
  AppState.currentState = 'active';
  global.requestIdleCallback = (callback) => {
    callback({ didTimeout: false, timeRemaining: () => 20 });
    return 1;
  };
  global.cancelIdleCallback = jest.fn();
  const listener = jest.spyOn(BackHandler, 'addEventListener');
  function ShowAccounts() {
    const open = useContext(OpenHomeAccounts);
    return <Button testID="show-accounts" title="Accounts" onPress={() => open?.()} />;
  }
  let setHome!: (next: boolean) => void;
  function Tabs() {
    const [home, update] = React.useState(true);
    setHome = update;
    return <HomePeriodHost isHome={home}><Trigger /><ShowAccounts /></HomePeriodHost>;
  }
  const view = renderWithProviders(<Tabs />);
  try {
    fireEvent.press(screen.getByTestId('open-period'));
    act(() => { listener.mock.calls.at(-1)![1](); });
    act(() => { jest.advanceTimersByTime(1400); });
    expect(screen.queryByTestId('account-scope-sheet')).toBeNull();
    const hidden = screen.getByTestId('home-accounts-overlay', { includeHiddenElements: true });
    expect(hidden.props.pointerEvents).toBe('none');
    expect(hidden.props.importantForAccessibility).toBe('no-hide-descendants');
    act(() => setHome(false));
    expect(screen.queryByTestId('account-scope-sheet')).toBeNull();
    expect(screen.getByTestId('home-accounts-overlay', { includeHiddenElements: true })).toBe(hidden);
    act(() => setHome(true));
    fireEvent.press(screen.getByTestId('show-accounts'));
    expect(screen.getByTestId('account-scope-sheet')).toBeTruthy();
    expect(screen.queryByTestId('date-period-option-today')).toBeNull();
    act(() => { listener.mock.calls.at(-1)![1](); });
    expect(screen.queryByTestId('account-scope-sheet', { includeHiddenElements: true })).toBeNull();
  } finally {
    view.unmount();
    global.requestIdleCallback = request;
    global.cancelIdleCallback = cancel;
    AppState.currentState = previous;
    jest.useRealTimers();
  }
});
