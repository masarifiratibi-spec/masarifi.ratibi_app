import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { DesignIcon, type AppIconName } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import type { useCreditCardStatement } from '@/features/core-finance/core-finance-queries';
import { translate } from '@/localization/i18n';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial,
  offlineSnapshot
} from '@/services/read-snapshot';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { getDateFormatter } from '@/utils/intl-formatters';
import { CardAmount } from './CardAmount';
import { formatCardAmount } from './credit-card-statement-presentation';

type StatementQuery = ReturnType<typeof useCreditCardStatement>;

export function CardActionRow({
  label,
  icon,
  expanded,
  onPress,
  children,
  valueLabel,
  testID
}: {
  label: string;
  icon: AppIconName;
  expanded?: boolean;
  onPress: () => void;
  children?: React.ReactNode;
  valueLabel?: string;
  testID?: string;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={valueLabel ? { text: valueLabel } : undefined}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.disclosure,
        direction === 'rtl' ? styles.rtlRow : styles.ltrRow,
        (pressed || expanded) && {
          backgroundColor: theme.colors.surfaces.brandSubtle
        }
      ]}
    >
      <DesignIcon
        name={icon}
        decorative
        label=""
        size="md"
        color={theme.colors.content.link}
      />
      <StyledText
        accessible={false}
        variant="subtitle"
        style={[styles.disclosureLabel, leadingTextStyle(direction)]}
      >
        {label}
      </StyledText>
      {children}
      <View style={expanded ? styles.chevronUp : undefined}>
        <DesignIcon
          name={expanded === undefined ? 'chevronEnd' : 'chevronDown'}
          direction={direction}
          label=""
          decorative
          size="md"
          color={theme.colors.content.link}
        />
      </View>
    </Pressable>
  );
}

const reasonLabels = {
  missing_terms: 'coreFinance.accounts.statement.missingTerms',
  invalid_timezone: 'coreFinance.accounts.statement.invalidTimezone',
  insufficient_history: 'coreFinance.accounts.statement.incomplete',
  unsupported_account_type: 'coreFinance.accounts.statement.unavailable'
} as const;

export function StatementFeedback({
  query,
  accountId
}: {
  query: StatementQuery;
  accountId: string;
}) {
  const data =
    hasReadableSnapshot(query) && query.data?.accountId === accountId
      ? query.data
      : undefined;
  return (
    <>
      <FinancialRefreshStatus query={query} />
      {data &&
      (query.fetchStatus === 'paused' || offlineSnapshot(data)) &&
      !query.isError ? (
        <StyledText variant="caption" accessibilityLiveRegion="polite">
          {translate('coreFinance.accounts.statement.cached')}
        </StyledText>
      ) : null}
      {!data?.statement ? (
        <StyledText variant="body" accessibilityLiveRegion="polite">
          {translate(
            query.isLoading
              ? 'coreFinance.state.loading'
              : data?.reason
                ? reasonLabels[data.reason]
                : 'coreFinance.accounts.statement.unavailable'
          )}
        </StyledText>
      ) : null}
      {query.isError && !isAuthoritativeReadDenial(query.error) ? (
        <ActionButton
          label={translate('coreFinance.action.retry')}
          variant="quiet"
          onPress={() => void query.refetch()}
        />
      ) : null}
    </>
  );
}

export function CreditCardStatementSection({
  accountId,
  currencyCode,
  hidden,
  query,
  onPayment,
  onEdit
}: {
  accountId: string;
  currencyCode: string;
  hidden: boolean;
  query: StatementQuery;
  onPayment?: () => void;
  onEdit?: () => void;
}) {
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  const data =
    hasReadableSnapshot(query) && query.data?.accountId === accountId
      ? query.data
      : undefined;
  const statement = data?.statement;
  const paid = !hidden && statement?.remainingDueMinor === 0;
  const showPayment = Boolean(
    onPayment && (hidden || data?.debtMinor == null || data.debtMinor > 0)
  );
  const leading = leadingTextStyle(direction);
  const row = direction === 'rtl' ? styles.rtlRow : styles.ltrRow;
  const border = { borderColor: theme.colors.borders.default };
  return (
    <View style={styles.panels}>
      <View
        testID="credit-card-statement"
        style={[
          styles.summary,
          border,
          { backgroundColor: theme.colors.surfaces.card }
        ]}
      >
        <StyledText
          accessibilityRole="header"
          variant="subtitle"
          style={leading}
        >
          {translate(
            statement
              ? 'coreFinance.accounts.statement.remainingDue'
              : data?.reason === 'insufficient_history'
                ? 'coreFinance.accounts.statement.first'
                : 'coreFinance.accounts.statement.title'
          )}
        </StyledText>
        {statement ? (
          <>
            <View style={row}>
              <CardAmount
                amount={statement.remainingDueMinor}
                currencyCode={currencyCode}
                hidden={hidden}
                headline
              />
            </View>
            <StyledText
              variant="body"
              style={[leading, { color: theme.colors.content.secondary }]}
            >
              {paid
                ? translate('coreFinance.accounts.statement.noAmountDue')
                : [
                    translate('coreFinance.accounts.statement.dueDate'),
                    getDateFormatter(
                      locale === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en-US',
                      { day: 'numeric', month: 'long', timeZone: 'UTC' }
                    ).format(new Date(statement.dueDate))
                  ].join(' · ')}
            </StyledText>
          </>
        ) : null}
        <StatementFeedback accountId={accountId} query={query} />
        {data?.reason === 'missing_terms' && onEdit ? (
          <ActionButton
            label={translate('coreFinance.accounts.statement.editTerms')}
            onPress={onEdit}
          />
        ) : null}
        {showPayment && onPayment ? (
          <ActionButton
            label={translate('coreFinance.accounts.statement.recordPayment')}
            variant={
              data?.reason === 'missing_terms' && onEdit
                ? 'secondary'
                : 'primary'
            }
            onPress={onPayment}
          />
        ) : null}
        {statement ? (
          <CardActionRow
            label={translate('coreFinance.accounts.statement.detailsLink')}
            icon="receipt"
            onPress={() =>
              router.push({
                pathname: '/accounts/[id]/statement',
                params: { id: accountId }
              })
            }
          />
        ) : null}
      </View>
      <View
        style={[
          styles.links,
          border,
          { backgroundColor: theme.colors.surfaces.card }
        ]}
      >
        {onPayment ? (
          <CardActionRow
            testID="credit-card-record-purchase"
            label={translate('coreFinance.accounts.statement.recordPurchase')}
            icon="add"
            onPress={() =>
              router.push({
                pathname: '/accounts/[id]/purchase',
                params: { id: accountId }
              })
            }
          />
        ) : null}
        {statement ? (
          <View style={onPayment && [styles.separator, border]}>
            <CardActionRow
              testID="credit-card-next-statement"
              label={translate('coreFinance.accounts.statement.nextOperations')}
              icon="calendar"
              valueLabel={
                formatCardAmount(
                  statement.newCyclePurchasesMinor,
                  currencyCode,
                  hidden,
                  locale
                ).accessibilityLabel
              }
              onPress={() =>
                router.push({
                  pathname: '/accounts/[id]/statement-operations',
                  params: { id: accountId, cycle: 'next' }
                })
              }
            >
              <CardAmount
                amount={statement.newCyclePurchasesMinor}
                currencyCode={currencyCode}
                hidden={hidden}
              />
            </CardActionRow>
          </View>
        ) : null}
        <View
          style={
            onPayment || statement ? [styles.separator, border] : undefined
          }
        >
          <CardActionRow
            testID="credit-card-history"
            label={translate('coreFinance.accounts.statement.allActivity')}
            icon="transactions"
            onPress={() =>
              router.push({
                pathname: '/accounts/[id]/statement-operations',
                params: { id: accountId, cycle: 'all' }
              })
            }
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panels: { gap: spacing.md },
  summary: {
    borderRadius: radius.card,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm
  },
  links: {
    borderRadius: radius.card,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    overflow: 'hidden'
  },
  separator: { borderTopWidth: StyleSheet.hairlineWidth },
  ltrRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtlRow: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  disclosure: {
    alignItems: 'center',
    alignSelf: 'stretch',
    minHeight: 64,
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.control
  },
  disclosureLabel: { flex: 1, fontSize: 16, lineHeight: 25 },
  chevronUp: { transform: [{ rotate: '180deg' }] }
});
