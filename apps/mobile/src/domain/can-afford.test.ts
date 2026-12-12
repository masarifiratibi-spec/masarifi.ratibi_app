import { checkAffordability } from './can-afford';
import { calculateCycleForecast, type CycleForecast } from './cycle-forecast';
import type { SalaryCycle } from './financial-planning';

const money = (minorUnits: number) => ({
  status: 'available' as const,
  value: { minorUnits, currencyCode: 'AED', scale: 2 },
  estimated: false,
  asOf: null
});

const forecast: CycleForecast = {
  unavailableReason: null,
  currencyCode: 'AED',
  forecastMinor: 0,
  paceMinor: 10000,
  remainingDays: 10,
  completedDays: 5,
  openingThresholdMinor: 0,
  status: 'green',
  calculatedAt: '2026-12-10T08:00:00.000Z',
  availableMinor: 300000,
  todaySpendingMinor: 2000,
  paceNumeratorMinor: 50000
};

function cycle(remainingMinor: number, days = 10): SalaryCycle {
  return {
    cycleForecast: {
      ...forecast,
      forecastMinor: calculateCycleForecast(forecast)
    },
    profileId: 'salary',
    startReceiptId: 'receipt',
    startDate: '2026-11-25',
    projectedNextSalaryDate: '2026-12-20',
    daysRemaining: days,
    income: money(1000000),
    expenses: money(500000),
    reservedObligations: money(200000),
    remaining: money(remainingMinor),
    suggestedDaily: money(Math.floor(remainingMinor / days)),
    previousCycleComparison: {
      status: 'unavailable',
      reason: 'insufficient_history'
    },
    salaryState: 'on_time',
    dataState: 'ready'
  } as SalaryCycle;
}

it('says a small purchase is fine (green)', () => {
  const result = checkAffordability(cycle(300000), 5000);
  expect(result).toMatchObject({
    status: 'ready',
    check: {
      tone: 'green',
      dailyBeforeMinor: 30000,
      dailyAfterMinor: 29500,
      reservedMinor: 200000
    }
  });
});

it('warns when the daily amount drops by more than 20% (yellow)', () => {
  const result = checkAffordability(cycle(300000), 100000);
  expect(result).toMatchObject({
    check: { tone: 'yellow', dailyAfterMinor: 20000 }
  });
});

it('suggests waiting when the purchase eats into obligations money (red)', () => {
  const result = checkAffordability(cycle(300000), 300001);
  expect(result).toMatchObject({
    check: {
      tone: 'red',
      dailyAfterMinor: 0,
      postponedDailyMinor: 30000,
      remainingAfterMinor: -1
    }
  });
});

it('matches the forecast screen before and after the purchase', () => {
  const result = checkAffordability(cycle(300000), 5000);
  if (result.status !== 'ready') throw new Error('expected a result');
  expect(result.check.forecastBeforeMinor).toBe(
    calculateCycleForecast(forecast)
  );
  expect(result.check.forecastAfterMinor).toBe(
    calculateCycleForecast({
      ...forecast,
      availableMinor: 295000,
      todaySpendingMinor: 7000
    })
  );
});

it('needs an active salary cycle', () => {
  expect(checkAffordability(undefined, 100)).toEqual({
    status: 'unavailable',
    reason: 'no_cycle'
  });
  expect(checkAffordability(cycle(300000, 0), 100)).toEqual({
    status: 'unavailable',
    reason: 'cycle_elapsed'
  });
});
