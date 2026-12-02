import type { Locale } from '@/domain/foundation';
import { translate } from '@/localization/i18n';
import { formatFinancialDisplayValue } from '@/utils/format-financial-value';

export type StatementCycle = 'completed' | 'next';

export function formatCardAmount(
  amount: number | null,
  currencyCode: string,
  hidden: boolean,
  locale: Locale,
  showPositiveSign = false
) {
  const value = formatFinancialDisplayValue({
    minorUnits: amount ?? undefined,
    currencyCode,
    locale,
    sign:
      amount !== null && amount < 0
        ? 'negative'
        : showPositiveSign && (amount ?? 0) > 0
          ? 'positive'
          : 'none',
    state: hidden ? 'hidden' : amount === null ? 'unknown' : 'estimated'
  });
  return hidden
    ? { ...value, accessibilityLabel: translate('designSystem.privacy.hidden') }
    : value;
}
