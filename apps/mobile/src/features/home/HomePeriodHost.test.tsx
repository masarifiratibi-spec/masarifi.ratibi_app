import React, { useContext } from 'react';
import { BackHandler, Button, Platform } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { todayPeriod } from '@/features/filters/date-period';
import { HomePeriodHost, OpenHomePeriod } from './HomePeriodHost';

const apply = jest.fn();
function Trigger() {
  const open = useContext(OpenHomePeriod);
  return <Button testID="open-period" title="Period" onPress={() => open?.({
    period: todayPeriod(),
    onApply: apply
  })} />;
}

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  apply.mockClear();
});
afterEach(() => jest.restoreAllMocks());

it('blocks the tabs, applies a choice once and restores access', () => {
  renderWithProviders(<HomePeriodHost isHome><Trigger /></HomePeriodHost>);
  fireEvent.press(screen.getByTestId('open-period'));
  const tabs = screen.getByTestId('period-host-tabs', { includeHiddenElements: true });
  expect(tabs.props.pointerEvents).toBe('none');
  expect(tabs.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(screen.queryByTestId('app-sheet-modal')).toBeNull();
  fireEvent.press(screen.getByTestId('date-period-option-yesterday'));
  expect(apply).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('home-period-overlay')).toBeNull();
  expect(screen.getByTestId('period-host-tabs').props.pointerEvents).toBe('auto');
});

it('dismisses on hardware back without saving a custom range', () => {
  const listener = jest.spyOn(BackHandler, 'addEventListener');
  renderWithProviders(<HomePeriodHost isHome><Trigger /></HomePeriodHost>);
  fireEvent.press(screen.getByTestId('open-period'));
  fireEvent.press(screen.getByTestId('date-period-option-custom'));
  const back = listener.mock.calls.at(-1)![1];
  act(() => { expect(back()).toBe(true); });
  expect(screen.queryByTestId('home-period-overlay')).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});

it('does not restore a dismissed sheet on a route change', () => {
  function Tabs() {
    const [home, setHome] = React.useState(true);
    return (
      <>
        <Button title="Switch" testID="switch" onPress={() => setHome(!home)} />
        <HomePeriodHost isHome={home}><Trigger /></HomePeriodHost>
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
