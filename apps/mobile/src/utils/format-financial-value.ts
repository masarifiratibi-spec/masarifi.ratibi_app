/**
 * Locale-aware financial value formatting.
 *
 * Constitution FR-023: financial numbers MUST use English numerals and
 * locale-aware formatting. Manual string assembly is prohibited (Product &
 * Technical Constraints). We force Latin numerals by using the `en-US` numbering
 * system for the number portion, then attaching the currency code as a plain
 * label so the value is unambiguous in both Arabic and English.
 */

import { translate } from '@/localization/i18n';
import type { Locale } from '@/domain/foundation';
import { getDateFormatter, getNumberFormatter } from './intl-formatters';
import {
  getCurrencyMinorUnitScale,
  minorToMajorAmountText
} from '@/domain/currencies';

const LATIN_NUMERAL_LOCALES: Record<Locale, string> = {
  ar: 'ar-u-nu-latn',
  en: 'en-US-u-nu-latn'
};

export interface EstimatedAggregateLabel {
  amount: number;
  sourceCurrencyCode: string;
  reportingCurrencyCode: string;
  isEstimated: boolean;
}

export type FinancialDisplayState =
  | 'confirmed'
  | 'estimated'
  | 'pending'
  | 'unknown'
  | 'absent'
  | 'hidden';

export type FinancialDisplaySign = 'positive' | 'negative' | 'none';

export interface FinancialDisplayValue {
  text: string;
  accessibilityLabel: string;
}

export function formatAmount(
  value: number,
  currencyCode: string,
  locale: Locale
): string {
  const numberPart = getNumberFormatter(LATIN_NUMERAL_LOCALES[locale], {
    minimumFractionDigits: getCurrencyMinorUnitScale(currencyCode),
    maximumFractionDigits: getCurrencyMinorUnitScale(currencyCode)
  }).format(value);
  return `${numberPart}\u00a0${currencyCode}`;
}

export function formatMinorAmount(
  minorUnits: number,
  currencyCode: string,
  locale: Locale
): string {
  const exactAmount = minorToMajorAmountText(minorUnits, currencyCode);
  const negative = exactAmount.startsWith('-');
  const [whole, fraction] = (negative ? exactAmount.slice(1) : exactAmount).split(
    '.'
  );
  const formatter = getNumberFormatter(LATIN_NUMERAL_LOCALES[locale]);
  const numberPart = formatter.format(Number(whole) * (negative ? -1 : 1));
  const displayFraction = (fraction ?? '').padEnd(
    getCurrencyMinorUnitScale(currencyCode),
    '0'
  );
  const decimal = displayFraction ? decimalSeparator(formatter) : '';
  return `${numberPart}${decimal}${displayFraction}\u00a0${currencyCode}`;
}

/**
 * Formats a positive decimal exactly as written in its source (for example a
 * bank message), without rounding it to any currency's minor units. The digits
 * after the separator are kept as they are; only the whole part is grouped.
 * Returns null for anything that is not a plain positive decimal.
 */
export function formatExactDecimalAmount(
  decimalText: string,
  currencyCode: string | null,
  locale: Locale
): string | null {
  const match = /^(0|[1-9]\d{0,15})(?:\.(\d{1,3}))?$/.exec(decimalText);
  if (!match) return null;
  const [, whole, fraction] = match;
  const formatter = getNumberFormatter(LATIN_NUMERAL_LOCALES[locale]);
  const wholeValue = Number(whole);
  // Beyond the safe integer range keep the digits as written instead of rounding.
  const numberPart = Number.isSafeInteger(wholeValue)
    ? formatter.format(wholeValue)
    : whole;
  const decimal = fraction ? `${decimalSeparator(formatter)}${fraction}` : '';
  return `${numberPart}${decimal}${currencyCode ? `\u00a0${currencyCode}` : ''}`;
}

function decimalSeparator(formatter: Intl.NumberFormat): string {
  // iOS Hermes provides format(), but not NumberFormat.formatToParts().
  // Probe a small positive value so grouping and amount rounding are irrelevant.
  return typeof formatter.formatToParts === 'function'
    ? (formatter.formatToParts(1.1).find((part) => part.type === 'decimal')
        ?.value ?? '.')
    : formatter
        .format(1.1)
        .replace(
          /[0-9\u0660-\u0669\u06f0-\u06f9\u061c\u200e\u200f\u2066-\u2069]/g,
          ''
        ) || '.';
}

export function formatFinancialDisplayValue({
  value,
  minorUnits,
  currencyCode,
  locale,
  sign,
  state
}: {
  value?: number;
  minorUnits?: number;
  currencyCode: string;
  locale: Locale;
  sign: FinancialDisplaySign;
  state: FinancialDisplayState;
}): FinancialDisplayValue {
  if (state === 'hidden') {
    return {
      text: `\u2066•••• ${currencyCode}\u2069`,
      accessibilityLabel: translate('designSystem.privacy.hidden', locale)
    };
  }
  if (state === 'unknown') {
    const text = `\u2066— ${currencyCode}\u2069`;
    return { text, accessibilityLabel: text };
  }
  if (state === 'absent') {
    const text = '\u2066Not available\u2069';
    return { text, accessibilityLabel: text };
  }

  const amount =
    minorUnits === undefined
      ? formatAmount(Math.abs(value ?? 0), currencyCode, locale)
      : formatMinorAmount(Math.abs(minorUnits), currencyCode, locale);
  const prefix = sign === 'positive' ? '+' : sign === 'negative' ? '-' : '';
  const text = `\u2066${prefix}${amount}\u2069`;
  return { text, accessibilityLabel: text };
}

export function formatDate(timestamp: number, locale: Locale, timeZone?: string): string {
  return getDateFormatter(LATIN_NUMERAL_LOCALES[locale], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone
  }).format(new Date(timestamp));
}

export function formatDateTime(timestamp: number, locale: Locale, timeZone?: string): string {
  return getDateFormatter(LATIN_NUMERAL_LOCALES[locale], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone
  }).format(new Date(timestamp));
}

export function formatEstimatedAggregateLabel(
  amount: number,
  sourceCurrencyCode: string,
  reportingCurrencyCode: string,
  isEstimated: boolean
): EstimatedAggregateLabel {
  return {
    amount,
    sourceCurrencyCode,
    reportingCurrencyCode,
    isEstimated
  };
}
