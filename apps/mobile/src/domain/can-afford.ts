import { calculateCycleForecast } from './cycle-forecast';
import type { SalaryCycle } from './financial-planning';

/**
 * T47 "أقدر أتحمّل؟": answers from the salary cycle the app already shows
 * (T2 forecast, T7 daily limit) without recording anything.
 *
 * - red: the purchase eats into the money kept for obligations due before
 *   the next salary (what is left after reserving them goes below zero);
 * - green: the daily amount after the purchase drops by 20% or less;
 * - yellow: anything in between.
 */
export type AffordTone = 'green' | 'yellow' | 'red';

export interface AffordCheck {
  tone: AffordTone;
  currencyCode: string;
  daysRemaining: number;
  reservedMinor: number;
  remainingBeforeMinor: number;
  remainingAfterMinor: number;
  dailyBeforeMinor: number;
  dailyAfterMinor: number;
  /** Daily amount kept if the purchase waits until after the salary. */
  postponedDailyMinor: number;
  /** End-of-cycle balance on the forecast screen, before and after. */
  forecastBeforeMinor: number | null;
  forecastAfterMinor: number | null;
}

export type AffordResult =
  | { status: 'ready'; check: AffordCheck }
  | { status: 'unavailable'; reason: 'no_cycle' | 'cycle_elapsed' };

export function checkAffordability(
  cycle: SalaryCycle | undefined,
  amountMinor: number
): AffordResult {
  if (!cycle?.profileId || cycle.remaining.status !== 'available')
    return { status: 'unavailable', reason: 'no_cycle' };
  if (cycle.daysRemaining <= 0)
    return { status: 'unavailable', reason: 'cycle_elapsed' };
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    throw new RangeError('AFFORD_AMOUNT_INVALID');

  const days = cycle.daysRemaining;
  const { minorUnits: remainingBeforeMinor, currencyCode } =
    cycle.remaining.value;
  const dailyBeforeMinor =
    cycle.suggestedDaily.status === 'available'
      ? cycle.suggestedDaily.value.minorUnits
      : Math.max(0, Math.floor(remainingBeforeMinor / days));
  const remainingAfterMinor = remainingBeforeMinor - amountMinor;
  const dailyAfterMinor = Math.max(0, Math.floor(remainingAfterMinor / days));
  const tone: AffordTone =
    remainingAfterMinor < 0
      ? 'red'
      : dailyBeforeMinor > 0 && dailyAfterMinor * 5 >= dailyBeforeMinor * 4
        ? 'green'
        : 'yellow';

  const forecast = cycle.cycleForecast;
  const forecastUsable =
    forecast !== undefined &&
    forecast.currencyCode === currencyCode &&
    forecast.forecastMinor !== null &&
    forecast.availableMinor !== null &&
    forecast.todaySpendingMinor !== null;
  const forecastAfterMinor = forecastUsable
    ? calculateCycleForecast({
        ...forecast,
        availableMinor: forecast.availableMinor! - amountMinor,
        todaySpendingMinor: forecast.todaySpendingMinor! + amountMinor
      })
    : null;

  return {
    status: 'ready',
    check: {
      tone,
      currencyCode,
      daysRemaining: days,
      reservedMinor:
        cycle.reservedObligations.status === 'available'
          ? cycle.reservedObligations.value.minorUnits
          : 0,
      remainingBeforeMinor,
      remainingAfterMinor,
      dailyBeforeMinor,
      dailyAfterMinor,
      postponedDailyMinor: dailyBeforeMinor,
      forecastBeforeMinor: forecastUsable ? forecast.forecastMinor : null,
      forecastAfterMinor
    }
  };
}
