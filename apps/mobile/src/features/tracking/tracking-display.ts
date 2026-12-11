import { currentLocale, translate } from '@/localization/i18n';
import { formatDateTime, formatMinorAmount } from '@/utils/format-financial-value';

export function trackingReasonSummary(reasonCodes: readonly string[]): string {
  return reasonCodes
    .map((code) => translate(`tracking.reason.${code}` as never))
    .join(' · ');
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
    if (typeof decimal === 'string' && /^(?:0|[1-9]\d{0,15})(?:\.\d{1,3})?$/.test(decimal))
      return typeof values.currency === 'string' ? `${decimal} ${values.currency}` : decimal;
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
