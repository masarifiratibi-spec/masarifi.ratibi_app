import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { layoutDirectionStyle } from '@/design-system/direction';
import {
  AmountText,
  CategoryIcon
} from '@/design-system/components/financial/FinancialPrimitives';
import { resolveCategoryVisual } from '@/design-system/components/financial/category-visuals';
import { borderWidth, elevation, radius, spacing } from '@/design-system/tokens';
import type { Category, Transaction } from '@/domain/core-finance';
import {
  localizedDemoAccountName,
  localizedDemoTransactionTitle
} from '@/domain/core-finance-seeds';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatDateTime } from '@/utils/format-financial-value';
import { projectTransaction } from './transaction-presentation';
import { editorialFontFamilyForLocale } from '@/design-system/typography';

export function TransactionCard({
  accountName,
  category,
  contained = false,
  groupedPosition,
  hidden,
  largeText,
  testIDPrefix,
  transaction,
  financialGroup,
  sign,
  activityLabel,
  amountAccessibilityLabel,
  onPress
}: {
  accountName?: string;
  category?: Category;
  contained?: boolean;
  groupedPosition?: 'first' | 'middle' | 'last' | 'only';
  hidden: boolean;
  largeText: boolean;
  testIDPrefix: 'account' | 'home';
  transaction: Transaction;
  financialGroup?: 'expense' | 'income';
  sign?: 'negative' | 'positive';
  activityLabel?: string;
  amountAccessibilityLabel?: string;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const presentation = projectTransaction(transaction, locale, undefined, category, timeZone);
  const amountSign = sign ?? (transaction.type === 'reversal'
    ? transaction.adjustmentSign === 1 ? 'positive' : 'negative'
    : undefined);
  const accountActivity = testIDPrefix === 'account';
  const statementRow = accountActivity && contained;
  const activityDate = accountActivity && groupedPosition
    ? formatDateTime(transaction.occurredAt, locale, timeZone)
    : presentation.dateLabel;
  const localizedAccountName = accountActivity ? undefined : localizedDemoTransactionTitle(
    transaction.id,
    locale
  )
    ? localizedDemoAccountName(transaction.accountId, locale) ?? accountName
    : accountName;
  const visualKey = transaction.categoryId;
  const categoryVisual = resolveCategoryVisual(visualKey, 'category');
  const categoryLabel = activityLabel ?? presentation.categoryName ?? translateDynamic(
    categoryVisual?.labelKey ??
      (transaction.categoryId
        ? `coreFinance.meaning.${presentation.meaning}`
        : 'coreFinance.ledger.uncategorized'),
    {},
    locale
  );
  const fixedHomeCard = testIDPrefix === 'home' && !groupedPosition && !largeText;

  return (
    <Pressable
      testID={`${testIDPrefix}-transaction-row-${transaction.id}`}
      accessibilityLabel={[
        presentation.title,
        categoryLabel,
        localizedAccountName,
        activityDate
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityRole="button"
      accessibilityValue={amountAccessibilityLabel ? { text: amountAccessibilityLabel } : undefined}
      onPress={onPress ?? (() => router.push(`/transactions/${transaction.id}`))}
      style={({ pressed }) => [
        styles.card,
        fixedHomeCard && styles.fixedHome,
        !groupedPosition && !contained && elevation.card,
        contained && styles.contained,
        groupedPosition && styles.grouped,
        largeText && !fixedHomeCard
          ? styles.stacked
          : { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' },
        {
          backgroundColor: theme.colors.surfaces.card,
          borderColor: groupedPosition
            ? theme.colors.borders.default
            : theme.colors.horizon.sheetBorder
        },
        groupedPosition === 'first' && styles.groupedFirst,
        (groupedPosition === 'middle' || groupedPosition === 'last') && {
          borderTopColor: theme.colors.borders.subtle,
          borderTopWidth: 1
        },
        groupedPosition === 'only' && styles.groupedOnly,
        pressed && { backgroundColor: theme.colors.interactions.quietPressed }
      ]}
    >
      <View
        testID={`${testIDPrefix}-transaction-info-${transaction.id}`}
        style={[
          styles.info,
          { flexDirection: direction === 'rtl' ? 'row-reverse' : 'row' }
        ]}
      >
        <CategoryIcon
          label={categoryLabel}
          size={fixedHomeCard ? 'sm' : groupedPosition ? 38 : 'md'}
          visualKey={visualKey}
        />
        <View
          testID={`${testIDPrefix}-transaction-text-${transaction.id}`}
          style={[
            styles.text,
            { alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start' }
          ]}
        >
          <Text
            numberOfLines={fixedHomeCard ? 1 : largeText ? undefined : 2}
            style={[
              styles.title,
              fixedHomeCard && styles.compactHomeTitle,
              groupedPosition && styles.groupedTitle,
              {
                color: theme.colors.content.primary,
                fontFamily: groupedPosition
                  ? editorialFontFamilyForLocale(locale, 700)
                  : undefined,
                textAlign: direction === 'rtl' ? 'right' : 'left',
                writingDirection: direction
              }
            ]}
          >
            {presentation.title}
          </Text>
          <Text
            numberOfLines={largeText && !fixedHomeCard ? undefined : statementRow ? 2 : 1}
            style={[
              styles.meta,
              fixedHomeCard && styles.compactHomeMeta,
              groupedPosition && styles.groupedMeta,
              accountActivity && styles.accountMeta,
              statementRow && styles.statementMeta,
              {
                color: theme.colors.content.secondary,
                fontFamily: groupedPosition
                  ? editorialFontFamilyForLocale(locale, 400)
                  : undefined,
                textAlign: direction === 'rtl' ? 'right' : 'left',
                writingDirection: direction
              }
            ]}
          >
            {groupedPosition && localizedAccountName
              ? `${categoryLabel} · ${localizedAccountName}`
              : categoryLabel}
          </Text>
          {accountActivity && groupedPosition ? (
            <Text style={[styles.accountMeta, { color: theme.colors.content.secondary, writingDirection: direction }]}>
              {activityDate}
            </Text>
          ) : null}
          {localizedAccountName && !groupedPosition ? (
            <View style={styles.account}>
              <View
                style={[
                  styles.accountDot,
                  { backgroundColor: theme.colors.content.link }
                ]}
              />
              <Text
                numberOfLines={largeText && !fixedHomeCard ? undefined : 1}
                style={[
                  styles.accountText,
                  largeText && testIDPrefix === 'home' && styles.wrappingAccountText,
                  { color: theme.colors.content.secondary }
                ]}
              >
                {localizedAccountName}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      <View
        testID={`${testIDPrefix}-transaction-amount-${transaction.id}`}
        style={[
          styles.amount,
          largeText && !fixedHomeCard && styles.amountStacked,
          {
            alignItems: direction === 'rtl' ? 'flex-start' : 'flex-end',
            alignSelf: largeText && !fixedHomeCard
              ? direction === 'rtl'
                ? 'flex-start'
                : 'flex-end'
              : 'auto'
          }
        ]}
      >
        <AmountText
          color={transaction.type === 'reversal'
            ? theme.colors.financial[amountSign === 'positive' ? 'income' : 'expense']
            : undefined}
          currency={transaction.currencyCode}
          masked={hidden}
          meaning={financialGroup && transaction.type !== 'refund' ? financialGroup : presentation.meaning}
          sign={amountSign}
          minorUnits={transaction.amountMinor}
          size={groupedPosition ? 'compact' : 'home'}
        />
        {!groupedPosition ? (
          <Text
            style={[
              styles.date,
              fixedHomeCard && styles.compactHomeDate,
              accountActivity && styles.accountMeta,
              statementRow && styles.statementMeta,
              {
                color: accountActivity ? theme.colors.content.secondary : theme.colors.content.muted,
                textAlign: direction === 'rtl' ? 'left' : 'right',
                writingDirection: direction
              }
            ]}
          >
            {activityDate}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    borderRadius: radius.group,
    borderWidth: borderWidth.default,
    ...layoutDirectionStyle('ltr'),
    gap: spacing.md,
    minHeight: 80,
    overflow: 'hidden',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    writingDirection: 'ltr'
  },
  fixedHome: {
    height: 84,
    minHeight: 84,
    paddingVertical: spacing.sm
  },
  contained: { borderRadius: 0, borderWidth: 0 },
  grouped: {
    borderRadius: 0,
    borderWidth: 0,
    minHeight: 66,
    paddingHorizontal: 14,
    paddingVertical: 13
  },
  groupedFirst: { borderTopWidth: 0 },
  groupedOnly: { borderTopWidth: 0 },
  stacked: { alignItems: 'stretch', flexDirection: 'column' },
  info: { alignItems: 'center', flex: 1, gap: spacing.md, minWidth: 0 },
  text: { flex: 1, gap: 2, minWidth: 0 },
  title: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
  compactHomeTitle: { fontSize: 14, lineHeight: 18 },
  groupedTitle: { fontSize: 14, lineHeight: 18 },
  meta: { fontSize: 12, lineHeight: 17 },
  compactHomeMeta: { fontSize: 11, lineHeight: 15 },
  accountMeta: { fontSize: 13, lineHeight: 19 },
  statementMeta: { fontSize: 14, lineHeight: 21 },
  groupedMeta: {
    fontSize: 11,
    lineHeight: 15
  },
  account: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs,
    maxWidth: '100%'
  },
  accountText: { fontSize: 11, lineHeight: 15, writingDirection: 'auto' },
  wrappingAccountText: { flexShrink: 1 },
  accountDot: { borderRadius: radius.pill, height: 6, width: 6 },
  amount: { flexShrink: 0, gap: 2, maxWidth: '45%' },
  amountStacked: { maxWidth: '100%' },
  date: { fontSize: 11, lineHeight: 15, textAlign: 'right' },
  compactHomeDate: { fontSize: 10, lineHeight: 14 }
});
