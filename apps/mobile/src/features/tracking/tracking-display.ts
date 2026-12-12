import { currentLocale, translate } from '@/localization/i18n';
import { formatDateTime, formatExactDecimalAmount, formatMinorAmount } from '@/utils/format-financial-value';

// Match Array.find semantics if multiple candidates refer to one detected event.
export function firstDuplicateByEvent<T extends { detectedEventId: string }>(
  candidates: readonly T[] | undefined
) {
  const first = new Map<string, T>();
  for (const candidate of candidates ?? []) {
    if (!first.has(candidate.detectedEventId)) {
      first.set(candidate.detectedEventId, candidate);
    }
  }
  return first;
}

export function trackingReasonSummary(reasonCodes: readonly string[]): string {
  return reasonCodes
    .map((code) => translate(`tracking.reason.${code}` as never))
    .join(' · ');
}

const shortReasonKeys: Record<string, string> = {
  source_currency_required: 'tracking.reasonShort.source_currency_required',
  source_currency_account_required: 'tracking.reasonShort.source_currency_account_required',
  source_currency_account_ambiguous: 'tracking.reasonShort.source_currency_account_ambiguous',
  source_currency_account_invalid: 'tracking.reasonShort.source_currency_account_invalid'
};

/** A short row title for the review list; the detail screen keeps the full reason. */
export function trackingReasonShort(reasonCodes: readonly string[]): string | null {
  const keys = reasonCodes.map((code) => shortReasonKeys[code]);
  if (!keys.length || keys.some((key) => !key)) return null;
  return keys.map((key) => translate(key as never)).join(' · ');
}

export function trackingFieldLabel(field: string): string {
  const keyByField: Record<string, string> = {
    amountMinor: 'coreFinance.form.amount',
    currencyCode: 'coreFinance.accounts.currency',
    merchant: 'voice.review.merchant',
    accountId: 'coreFinance.transaction.account',
    categoryId: 'coreFinance.transaction.category'
  };
  return translate(
    (keyByField[field] ?? 'tracking.review.unknownField') as never
  );
}

export function trackingReviewAmount(
  values: Record<string, unknown>,
  sourceCurrencyReview: boolean
): string {
  const currency = values.currencyCode ?? values.currency;
  if (sourceCurrencyReview) {
    const decimal = values.sourceAmountDecimal;
    // The message's own digits, never rounded to a guessed currency's minor units.
    const exact = typeof decimal === 'string'
      ? formatExactDecimalAmount(
          decimal,
          typeof values.currency === 'string' ? values.currency : null,
          currentLocale()
        )
      : null;
    if (exact) return exact;
  } else if (typeof values.amountMinor === 'number' && typeof currency === 'string') {
    return formatMinorAmount(values.amountMinor, currency, currentLocale());
  }
  return translate('tracking.review.notDetected');
}

export function sourceCurrencyReviewContext(
  values: Record<string, unknown>,
  timeZone: string
): string | undefined {
  const parts = [];
  if (values.kind === 'income') parts.push(translate('coreFinance.type.income'));
  if (values.kind === 'expense') parts.push(translate('coreFinance.type.expense'));
  const occurredAt = values.occurredAt;
  const timestamp = typeof occurredAt === 'string' ? Date.parse(occurredAt) : occurredAt;
  if (typeof timestamp === 'number' && Number.isFinite(new Date(timestamp).getTime()))
    parts.push(formatDateTime(timestamp, currentLocale(), timeZone));
  return parts.length ? parts.join(' · ') : undefined;
}
