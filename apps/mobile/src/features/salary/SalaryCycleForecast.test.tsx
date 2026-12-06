import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import {
  nativeRowFlow,
  nativeTextAlignment,
  nearestStyledAncestor
} from '@/test-utils/native-direction';
import { fireEvent, waitFor } from '@testing-library/react-native';
import {
  available,
  money,
  type SalaryCycle
} from '@/domain/financial-planning';
import { changeLocale, translate, translateDynamic } from '@/localization/i18n';
import { financialPlanningService as planning } from '@/services/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { referenceCycleForecast } from '@/test-utils/cycle-forecast-fixture';
import { fixtureSalaryProfile } from '@/test-utils/financial-planning-fixtures';
import { renderWithProviders } from '@/test-utils/render';
import { formatMinorAmount } from '@/utils/format-financial-value';
import * as monthly from './monthly-salary-plan';
import { SalaryOverviewScreen } from './SalaryOverviewScreen';
import { inlineAmount } from './salary-text';

const value = (minor: number) => available(money(minor, 'SAR'));

function setup(
  mode:
    | 'final-week'
    | 'monthly'
    | 'offline'
    | 'hidden'
    | 'unconfirmed'
    | 'legacy'
    | 'warmup'
    | 'rtl',
  details = false
) {
  const locale = mode === 'hidden' || mode === 'rtl' ? 'ar' : 'en';
  changeLocale(locale);
  usePreferenceStore.setState({
    hideBalances: mode === 'hidden',
    timeZone: 'Asia/Riyadh'
  });
  const frequency = mode === 'hidden' ? 'weekly' : 'monthly';
  const cycle: SalaryCycle = {
    profileId: fixtureSalaryProfile.id,
    startReceiptId: mode === 'unconfirmed' ? null : 'confirmed-receipt',
    startDate: '2026-09-01',
    projectedNextSalaryDate: '2026-09-19',
    daysRemaining: 10,
    income: value(310_000),
    expenses: value(70_000),
    reservedObligations: value(0),
    remaining: value(mode === 'final-week' ? -12_345 : 240_000),
    suggestedDaily: value(24_000),
    previousCycleComparison: {
      status: 'unavailable',
      reason: 'insufficient_history'
    },
    salaryState: 'on_time',
    dataState: mode === 'offline' ? 'offline' : 'ready',
    ...(mode === 'legacy'
      ? {}
      : {
          cycleForecast: {
            ...referenceCycleForecast,
            ...(mode === 'final-week' ? {
              remainingDays: 7, todaySpendingMinor: 6789, openingThresholdMinor: 4321,
              availableMinor: -12345, finalWeekPayments: []
            } : {}),
            calculatedAt: new Date().toISOString(),
            ...(mode === 'warmup'
              ? {
                  forecastMinor: null,
                  status: null,
                  availableMinor: null,
                  unavailableReason: 'insufficient-history'
                }
              : {}),
            ...(mode === 'unconfirmed'
              ? {
                  forecastMinor: null,
                  status: null,
                  unavailableReason: 'no-current-cycle'
                }
              : {})
          }
        })
  };
  jest.spyOn(planning, 'getSalaryOverview').mockResolvedValue(cycle);
  jest
    .spyOn(planning, 'getSalaryProfile')
    .mockResolvedValue({ ...fixtureSalaryProfile, frequency });
  const plan = jest.spyOn(monthly, 'readMonthlyPlan').mockResolvedValue({
    received: mode !== 'unconfirmed',
    posted: undefined,
    expected: '2026-09-01',
    ambiguous: false,
    projectedNextSalaryDate: '2026-10-01',
    daysRemaining: 20,
    income: value(900_000),
    expenses: value(10_000),
    reservedObligations: value(0),
    remaining: value(890_000),
    suggestedDaily: value(44_500)
  });
  return { plan, view: renderWithProviders(<SalaryOverviewScreen details={details} />) };
}

afterEach(() => jest.restoreAllMocks());

it('retains negative availability and displays the daily spending and limit in the final week', async () => {
  const { view } = setup('final-week');
  await view.findByText(translate('planning.salary.finalWeek'));
  expect(view.getByText(translate('planning.salary.finalWeekEmpty'))).toBeOnTheScreen();
  for (const minor of [-12345, 6789, 4321]) {
    expect(view.getAllByText(formatMinorAmount(minor, 'SAR', 'en')).length).toBeGreaterThan(0);
  }
  view.unmount();
});

it('keeps confirmed availability and independently simulates an adjustable reduction', async () => {
  const { plan, view } = setup('monthly');
  await waitFor(() => expect(plan).toHaveBeenCalled());
  expect(
    await view.findByText(formatMinorAmount(240_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  expect(view.queryByText(formatMinorAmount(890_000, 'SAR', 'en'))).toBeNull();
  expect(
    view.getByText(formatMinorAmount(60_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  expect(
    view.getByLabelText(translate('planning.forecast.status.green'))
  ).toBeOnTheScreen();
  fireEvent.press(
    view.getByRole('button', { name: translate('planning.forecast.details') })
  );
  expect(
    view.getByRole('header', {
      name: translate('planning.forecast.calculationTitle')
    })
  ).toBeOnTheScreen();
  fireEvent.press(
    view.getByRole('button', {
      name: translate('planning.forecast.tryReduction')
    })
  );
  expect(
    view.getByText(formatMinorAmount(90_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  const slider = view.getByRole('adjustable', {
    name: translate('planning.forecast.reduction')
  });
  fireEvent(slider, 'accessibilityAction', {
    nativeEvent: { actionName: 'increment' }
  });
  expect(
    view.getByText(formatMinorAmount(91_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  fireEvent(slider, 'layout', { nativeEvent: { layout: { width: 300 } } });
  fireEvent(slider, 'responderMove', { nativeEvent: { locationX: 150 } });
  expect(
    view.getByText(formatMinorAmount(150_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  fireEvent(slider, 'responderMove', { nativeEvent: { locationX: 350 } });
  expect(
    view.getByText(formatMinorAmount(240_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  fireEvent.press(
    view.getByRole('button', {
      name: translate('planning.forecast.backToEstimate')
    })
  );
  expect(
    view.getByText(formatMinorAmount(60_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
});

it('shows a timestamped offline forecast without a current status or simulation', async () => {
  const { view } = setup('offline');
  expect(await view.findByText(/^Last estimate · /)).toBeOnTheScreen();
  expect(view.getByText("Last estimate")).toBeOnTheScreen();
  expect(
    view.getByText(formatMinorAmount(60_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  expect(
    view.queryByLabelText(translate('planning.forecast.status.green'))
  ).toBeNull();
  fireEvent.press(
    view.getByRole('button', { name: translate('planning.forecast.details') })
  );
  expect(
    view.queryByRole('button', {
      name: translate('planning.forecast.tryReduction')
    })
  ).toBeNull();
});

it('masks forecast details and status on the Arabic weekly route', async () => {
  const { view } = setup('hidden');
  expect(
    await view.findByRole('header', {
      name: translate('planning.forecast.title')
    })
  ).toBeOnTheScreen();
  expect(view.queryByText(formatMinorAmount(60_000, 'SAR', 'ar'))).toBeNull();
  expect(
    view.queryByLabelText(translate('planning.forecast.status.green'))
  ).toBeNull();
  expect(
    view.queryByRole('button', { name: translate('planning.forecast.details') })
  ).toBeNull();
});

it.each(['legacy', 'unconfirmed'] as const)(
  'keeps monthly allowance with %s summary data',
  async (mode) => {
    const { view } = setup(mode);
    expect(
      await view.findByText(formatMinorAmount(890_000, 'SAR', 'en'))
    ).toBeOnTheScreen();
    const reason =
      mode === 'unconfirmed'
        ? 'planning.forecast.reason.no-current-cycle'
        : 'planning.forecast.unavailable';
    expect(view.getByText(translate(reason))).toBeOnTheScreen();
    expect(
      view.queryByLabelText(translate('planning.forecast.status.green'))
    ).toBeNull();
  }
);

it('keeps the confirmed allowance during forecast warmup', async () => {
  const { plan, view } = setup('warmup');
  await waitFor(() => expect(plan).toHaveBeenCalled());
  expect(
    await view.findByText(
      translate('planning.forecast.reason.insufficient-history')
    )
  ).toBeOnTheScreen();
  expect(
    view.getByText(formatMinorAmount(240_000, 'SAR', 'en'))
  ).toBeOnTheScreen();
  expect(view.queryByText(formatMinorAmount(890_000, 'SAR', 'en'))).toBeNull();
  expect(
    view.queryByLabelText(translate('planning.forecast.status.green'))
  ).toBeNull();
});

it.each(['android', 'ios'] as const)(
  'anchors the Arabic forecast and status at the leading edge on %s',
  async (platform) => {
    const override = jest.replaceProperty(Platform, 'OS', platform);
    const { view } = setup('rtl');
    try {
      const title = await view.findByRole('header', {
        name: translate('planning.forecast.title')
      });
      const amount = view.getByText(formatMinorAmount(60_000, 'SAR', 'ar'));
      const status = view.getByLabelText(
        translate('planning.forecast.status.green')
      );
      expect(
        nativeRowFlow(nearestStyledAncestor(status, 'flexDirection'))
      ).toBe('rtl');
      for (const element of [title, amount, status]) {
        if (platform === 'android')
          expect(StyleSheet.flatten(element.props.style).textAlign).toBe(
            'left'
          );
        else expect(nativeTextAlignment(element)).toBe('right');
      }
    } finally {
      view.unmount();
      override.restore();
    }
  }
);

it('shows today’s fixed limit on the main screen and keeps the deposit link in cycle details', async () => {
  const { view } = setup('monthly');
  expect(
    await view.findByLabelText(
      translateDynamic('planning.salary.todaySpent', {
        spent: inlineAmount(formatMinorAmount(0, 'SAR', 'en')),
        limit: inlineAmount(formatMinorAmount(24_000, 'SAR', 'en'))
      })
    )
  ).toBeOnTheScreen();
  expect(view.getByText(inlineAmount(formatMinorAmount(0, 'SAR', 'en')))).toBeOnTheScreen();
  expect(view.getByText(inlineAmount(formatMinorAmount(24_000, 'SAR', 'en')))).toBeOnTheScreen();
  expect(view.queryByText(translate('planning.salary.dailyInsight'))).toBeNull();
  expect(view.queryByRole('button', { name: /Salary deposit/ })).toBeNull();
  expect(
    view.getByRole('button', { name: new RegExp(translate('planning.salary.cycleDetails')) })
  ).toBeOnTheScreen();
});

it('lists today’s limit, the live suggestion and the deposit in cycle details', async () => {
  const { view } = setup('monthly', true);
  expect(await view.findByText(translate('planning.salary.suggestedFromNow'))).toBeOnTheScreen();
  expect(view.getByText(translate('planning.forecast.openingThreshold'))).toBeOnTheScreen();
  expect(view.getByRole('button', { name: /Salary deposit/ })).toBeOnTheScreen();
});
