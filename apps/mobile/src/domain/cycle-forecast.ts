export interface CycleForecast {
  finalWeekPayments?: Array<{obligationId: string; scheduleItemId: string; name: string; dueDay: string; remainingMinor: string}>;
  unavailableReason:
    | 'no-current-cycle'
    | 'invalid-horizon'
    | 'insufficient-history'
    | 'inconsistent-scope'
    | 'opening-unavailable'
    | null;
  currencyCode: string;
  forecastMinor: number | null;
  paceMinor: number | null;
  remainingDays: number | null;
  completedDays: number;
  openingThresholdMinor: number | null;
  status: 'green' | 'yellow' | 'red' | null;
  calculatedAt: string;
  availableMinor: number | null;
  todaySpendingMinor: number | null;
  paceNumeratorMinor: number | null;
}

export function simulateCycleForecast(
  forecast: CycleForecast,
  dailyReductionMinor: number
): number | null {
  if (forecast.forecastMinor === null) return null;
  return calculateCycleForecast(forecast, dailyReductionMinor);
}

export function calculateCycleForecast(
  forecast: Pick<
    CycleForecast,
    | 'paceNumeratorMinor'
    | 'completedDays'
    | 'remainingDays'
    | 'availableMinor'
    | 'todaySpendingMinor'
  >,
  dailyReductionMinor = 0
): number | null {
  const {
    paceNumeratorMinor,
    completedDays,
    remainingDays,
    availableMinor,
    todaySpendingMinor
  } = forecast;
  if (
    paceNumeratorMinor === null ||
    completedDays < 3 ||
    remainingDays === null ||
    remainingDays < 1 ||
    availableMinor === null ||
    todaySpendingMinor === null ||
    !Number.isSafeInteger(dailyReductionMinor) ||
    dailyReductionMinor < 0
  )
    return null;

  const divisor = BigInt(completedDays);
  const reducedPace =
    BigInt(paceNumeratorMinor) - BigInt(dailyReductionMinor) * divisor;
  const pace = reducedPace > 0n ? reducedPace : 0n;
  const today = pace - BigInt(todaySpendingMinor) * divisor;
  const projected =
    (today > 0n ? today : 0n) + pace * BigInt(remainingDays - 1);
  const result = Number(
    BigInt(availableMinor) - (projected + divisor / 2n) / divisor
  );
  return Number.isSafeInteger(result) ? result : null;
}
