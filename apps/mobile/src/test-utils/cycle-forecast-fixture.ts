import type { CycleForecast } from '@/domain/cycle-forecast';

export const referenceCycleForecast: CycleForecast = {
  unavailableReason: null,
  currencyCode: 'SAR',
  forecastMinor: 60_000,
  paceMinor: 18_000,
  remainingDays: 10,
  completedDays: 3,
  openingThresholdMinor: 24_000,
  status: 'green',
  calculatedAt: '2026-09-09T12:00:00.000Z',
  availableMinor: 240_000,
  todaySpendingMinor: 0,
  paceNumeratorMinor: 54_000
};
