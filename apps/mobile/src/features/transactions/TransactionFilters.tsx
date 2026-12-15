import { parseUserAmountToMinor as parseAmountToMinor } from '@/domain/user-amount';
import React, { useEffect, useState } from 'react';
import {
  Pressable,
  useWindowDimensions,
  ScrollView,
  StyleSheet,
  type TextInput,
  View
} from 'react-native';
import { router } from 'expo-router';

import { DesignIcon } from '@/design-system/icons';
import { ActionButton } from '@/design-system/components/ActionButton';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import { StyledText } from '@/components/StyledText';
import { ChipSelector } from '@/design-system/components/forms/ChipControls';
import { FormField } from '@/design-system/components/forms/FormField';
import { PickerField } from '@/design-system/components/forms/PickerField';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import {
  syncStatuses,
  transactionSources,
  transactionTypes,
  type Account,
  type Category
} from '@/domain/core-finance';
import { minorToMajorAmountText } from '@/domain/currencies';
import {
  useAccounts,
  useCategories
} from '@/features/core-finance/core-finance-queries';
import { DateRangeSheet } from '@/features/filters/DateRangeSheet';
import {
  formatPeriodLabel,
  periodFromRange
} from '@/features/filters/date-period';
import { AccountPicker } from './AccountPicker';
import { CategoryFilterPicker } from './CategoryFilterPicker';
import { useTheme } from '@/state/theme-context';
import { usePreferenceStore } from '@/state/preferences';

const recordStatuses = [
  'posted',
  'pending',
  'failed',
  'reversed',
  'refunded',
  'deleted'
] as const;
const sortValues = ['newest', 'oldest', 'amount_high', 'amount_low'] as const;

function toggle<T>(values: T[], value: T): T[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}

export function TransactionFilters({
  onApplied,
  onCancelled
}: {
  onApplied?: () => void;
  onCancelled?: () => void;
} = {}) {
  const theme = useTheme();
  const baseCurrencyCode = usePreferenceStore(
    (state) => state.baseCurrencyCode
  );
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const monthStartDay = usePreferenceStore((state) => state.monthStartDay);
  const draft = useCoreFinanceViewState((state) => state.draftFilters);
  const edit = useCoreFinanceViewState((state) => state.editFilters);
  const apply = useCoreFinanceViewState((state) => state.applyFilters);
  const begin = useCoreFinanceViewState((state) => state.beginFilterSession);
  const cancel = useCoreFinanceViewState((state) => state.cancelFilterSession);
  const clear = useCoreFinanceViewState((state) => state.resetDraftFilters);
  const applied = useCoreFinanceViewState((state) => state.filters);
  const [minimum, setMinimum] = useState(() =>
    applied.minMinor === null
      ? ''
      : minorToMajorAmountText(
          applied.minMinor,
          applied.amountCurrencyCode ?? baseCurrencyCode
        )
  );
  const [maximum, setMaximum] = useState(() =>
    applied.maxMinor === null
      ? ''
      : minorToMajorAmountText(
          applied.maxMinor,
          applied.amountCurrencyCode ?? baseCurrencyCode
        )
  );
  const { width, fontScale } = useWindowDimensions();
  const direction = usePreferenceStore((state) => state.direction);
  const compact = width / fontScale < 360;
  const row = { direction, flexDirection: compact ? 'column' : 'row' } as const;
  const [expanded, setExpanded] = useState(() =>
    Boolean(
      applied.statuses.length ||
      applied.syncStatuses.length ||
      applied.reviewRequired !== null
    )
  );
  const detailCount =
    draft.statuses.length +
    draft.syncStatuses.length +
    Number(draft.reviewRequired !== null);
  const [validate, setValidate] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [picker, setPicker] = useState<'accounts' | 'categories' | null>(null);
  const accounts = useAccounts(true, draft.accountIds.length > 0);
  const categories = useCategories(true, draft.categoryIds.length > 0);
  const locale = currentLocale();
  const minimumRef = React.useRef<TextInput>(null);
  const maximumRef = React.useRef<TextInput>(null);
  const hasPeriod = draft.periodStart !== null || draft.periodEnd !== null;
  const period = periodFromRange(
    draft.periodStart,
    draft.periodEnd,
    Date.now(),
    { timeZone, monthStartDay }
  );
  const amountCurrencyCode = draft.amountCurrencyCode ?? baseCurrencyCode;
  // Keep the exact keyboard input, including a trailing decimal, until Apply.
  const minMinor = parseAmountToMinor(minimum, amountCurrencyCode);
  const maxMinor = parseAmountToMinor(maximum, amountCurrencyCode);
  const invalidMinimum = minimum.trim() !== '' && minMinor === null;
  const invalidMaximum = maximum.trim() !== '' && maxMinor === null;
  const inverted =
    minMinor !== null && maxMinor !== null && minMinor > maxMinor;
  const invalidAmount = translateDynamic('coreFinance.filters.invalidAmount', {
    currency: amountCurrencyCode
  });
  useEffect(begin, [begin]);
  const separator = locale === 'ar' ? '، ' : ', ';
  const unavailable = translate('coreFinance.filters.unavailable');
  const loading = translate('coreFinance.state.loading');
  const accountValue = draft.accountIds
    .map(
      (id) =>
        accounts.data?.find((account: Account) => account.id === id)?.name ??
        (accounts.isLoading ? loading : unavailable)
    )
    .join(separator);
  const categoryValue = draft.categoryIds
    .map((id) => {
      const category = categories.data?.find(
        (item: Category) => item.id === id
      );
      return category
        ? locale === 'ar'
          ? category.labelAr
          : category.labelEn
        : categories.isLoading
          ? loading
          : unavailable;
    })
    .join(separator);
  return (
    <View
      style={[
        styles.screen,
        Boolean(onApplied || onCancelled) && styles.sheetScreen
      ]}
    >
      <ScrollView
        contentContainerStyle={styles.stack}
        keyboardShouldPersistTaps="handled"
      >
        <FilterSection>
          <PickerField
            label={translate('coreFinance.filters.period')}
            value={
              hasPeriod
                ? formatPeriodLabel(period, locale, timeZone)
                : translate('coreFinance.filters.allDates')
            }
            onPress={() => setPeriodOpen(true)}
          />
          {hasPeriod ? (
            <ActionButton
              label={translate('coreFinance.filters.allDates')}
              variant="quiet"
              onPress={() => edit({ periodStart: null, periodEnd: null })}
            />
          ) : null}
          <DateRangeSheet
            visible={periodOpen}
            period={period}
            onApply={(next) =>
              edit({
                periodStart: next.periodStart,
                periodEnd: next.periodEnd
              })
            }
            onDismiss={() => setPeriodOpen(false)}
          />
          <View style={[styles.row, row]}>
            <View style={!compact && styles.cell}>
              <PickerField
                label={translate('coreFinance.filters.accounts')}
                value={accountValue || undefined}
                placeholder={translate('coreFinance.filters.any')}
                onPress={() => setPicker('accounts')}
              />
            </View>
            <View style={!compact && styles.cell}>
              <PickerField
                label={translate('coreFinance.filters.categories')}
                value={categoryValue || undefined}
                placeholder={translate('coreFinance.filters.any')}
                onPress={() => setPicker('categories')}
              />
            </View>
          </View>
        </FilterSection>
        {picker === 'accounts' ? (
          <AppSheet
            appearance="picker"
            title={translate('coreFinance.filters.accounts')}
            visible
            onDismiss={() => setPicker(null)}
          >
            <AccountPicker
              selectedIds={draft.accountIds}
              onSelect={(account) =>
                edit({ accountIds: toggle(draft.accountIds, account.id) })
              }
            />
          </AppSheet>
        ) : null}
        {picker === 'categories' ? (
          <AppSheet
            appearance="picker"
            title={translate('coreFinance.filters.categories')}
            visible
            onDismiss={() => setPicker(null)}
          >
            <CategoryFilterPicker
              selectedIds={draft.categoryIds}
              onSelect={(category) =>
                edit({ categoryIds: toggle(draft.categoryIds, category.id) })
              }
            />
          </AppSheet>
        ) : null}
        <FilterSection>
          <FilterChips
            title={translate('coreFinance.filters.types')}
            values={[...transactionTypes]}
            selected={draft.types}
            label={(value) => translate(`coreFinance.type.${value}` as never)}
            onToggle={(value) => edit({ types: toggle(draft.types, value) })}
          />
        </FilterSection>
        <FilterSection>
          <View style={[styles.row, row]}>
            <View style={!compact && styles.cell}>
              <FormField
                label={translate('coreFinance.filters.minimum')}
                variant="amount"
                inputRef={minimumRef}
                value={minimum}
                suffix={amountCurrencyCode}
                onChangeText={setMinimum}
                errorText={
                  validate && invalidMinimum ? invalidAmount : undefined
                }
              />
            </View>
            <View style={!compact && styles.cell}>
              <FormField
                label={translate('coreFinance.filters.maximum')}
                variant="amount"
                inputRef={maximumRef}
                value={maximum}
                suffix={amountCurrencyCode}
                onChangeText={setMaximum}
                errorText={
                  validate && invalidMaximum ? invalidAmount : undefined
                }
              />
            </View>
          </View>
          <FilterChips
            title={translate('coreFinance.filters.sort')}
            values={[...sortValues]}
            selected={[draft.sort]}
            label={(value) =>
              translate(`coreFinance.filters.sort.${value}` as never)
            }
            onToggle={(sort) => edit({ sort })}
          />
        </FilterSection>
        <FilterSection>
          <FilterChips
            title={translate('coreFinance.filters.sources')}
            values={[...transactionSources]}
            selected={draft.sources}
            label={(value) => translate(`coreFinance.source.${value}` as never)}
            onToggle={(value) =>
              edit({ sources: toggle(draft.sources, value) })
            }
          />
        </FilterSection>
        <FilterSection>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            testID="filter-details-toggle"
            onPress={() => setExpanded((value) => !value)}
            style={[styles.toggle, { direction }]}
          >
            <StyledText style={styles.cell} variant="subtitle">
              {translate('coreFinance.filters.statusAndReview')}
              {detailCount ? ` (${detailCount})` : ''}
            </StyledText>
            <View style={expanded && styles.up}>
              <DesignIcon
                decorative
                name="chevronDown"
                size="sm"
                color={theme.colors.primary}
              />
            </View>
          </Pressable>
          {expanded ? (
            <>
              <FilterChips
                title={translate('coreFinance.filters.statuses')}
                values={[...recordStatuses]}
                selected={draft.statuses}
                label={(value) =>
                  translate(`coreFinance.status.${value}` as never)
                }
                onToggle={(value) =>
                  edit({ statuses: toggle(draft.statuses, value) })
                }
              />
              <FilterChips
                title={translate('coreFinance.filters.syncStatuses')}
                values={[...syncStatuses]}
                selected={draft.syncStatuses}
                label={(value) =>
                  translate(`coreFinance.sync.${value}` as never)
                }
                onToggle={(value) =>
                  edit({ syncStatuses: toggle(draft.syncStatuses, value) })
                }
              />
              <FilterChips
                title={translate('coreFinance.filters.review')}
                values={[null, true, false]}
                selected={[draft.reviewRequired]}
                label={(value) =>
                  translate(
                    value === null
                      ? 'coreFinance.filters.reviewAll'
                      : value
                        ? 'coreFinance.filters.reviewRequired'
                        : 'coreFinance.filters.reviewNotRequired'
                  )
                }
                onToggle={(reviewRequired) => edit({ reviewRequired })}
              />
            </>
          ) : null}
        </FilterSection>
        <ActionButton
          label={translate('coreFinance.cancel')}
          variant="quiet"
          onPress={() => {
            cancel();
            if (onCancelled) onCancelled();
            else router.back();
          }}
        />
      </ScrollView>
      <View
        style={[
          styles.footer,
          {
            borderColor: theme.colors.border
          }
        ]}
      >
        {validate && inverted ? (
          <StyledText
            accessibilityRole="alert"
            style={{ color: theme.colors.status.danger }}
          >
            {translate('coreFinance.filters.rangeInvalid')}
          </StyledText>
        ) : null}
        <View style={[styles.row, row]}>
          <ActionButton
            label={translate('coreFinance.filters.clear')}
            variant="secondary"
            style={styles.reset}
            onPress={() => {
              clear();
              setMinimum('');
              setMaximum('');
              setValidate(false);
            }}
          />
          <ActionButton
            style={compact ? undefined : styles.cell}
            labelStyle={styles.cell}
            size="large"
            label={translate('coreFinance.filters.apply')}
            onPress={() => {
              setValidate(true);
              if (invalidMinimum || invalidMaximum || inverted) {
                if (!inverted) {
                  const field = invalidMinimum ? minimumRef : maximumRef;
                  field.current?.focus();
                }
                return;
              }
              edit({
                minMinor,
                maxMinor,
                amountCurrencyCode:
                  minMinor !== null || maxMinor !== null
                    ? amountCurrencyCode
                    : null
              });
              apply();
              if (onApplied) onApplied();
              else router.back();
            }}
          />
        </View>
      </View>
    </View>
  );
}

function FilterSection({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View
      testID="advanced-filter-section"
      style={[
        styles.section,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border
        }
      ]}
    >
      {children}
    </View>
  );
}

function FilterChips<T extends string | boolean | null>({
  title,
  values,
  selected,
  label,
  onToggle
}: {
  title: string;
  values: T[];
  selected: T[];
  label: (value: T) => string;
  onToggle: (value: T) => void;
}) {
  const labels = values.map(label);
  return (
    <>
      <StyledText variant="subtitle">{title}</StyledText>
      <ChipSelector
        equalColumns
        options={labels}
        selected={selected.map(label)}
        onToggle={(selectedLabel) => {
          const index = labels.indexOf(selectedLabel);
          if (index >= 0) onToggle(values[index]);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: { gap: 10 },
  cell: { flex: 1, minWidth: 0 },
  reset: { minHeight: 56 },
  toggle: { flexDirection: 'row', gap: 8, minHeight: 48, alignItems: 'center' },
  up: { transform: [{ rotate: '180deg' }] },
  screen: { flex: 1 },
  sheetScreen: { flexShrink: 1, height: 560 },
  stack: { gap: 12, paddingBottom: 24 },
  section: { borderRadius: 12, borderWidth: 1, gap: 10, padding: 12 },
  footer: { borderTopWidth: 1, gap: 8, paddingVertical: 8 }
});
