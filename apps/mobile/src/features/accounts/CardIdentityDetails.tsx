import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { DesignIcon, type AppIconName } from '@/design-system/icons';
import { accountScreenColors } from '@/design-system/tokens';
import type { Account } from '@/domain/core-finance';
import { translate, translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { AccountBankFace } from './AccountBankFace';
import { CardAmount } from './CardAmount';
import { CardActionRow } from './CreditCardStatementSection';

export function CardIdentityDetails({
  account,
  hidden,
  archiveLabel
}: {
  account: Account;
  hidden: boolean;
  archiveLabel: string;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  const colors = accountScreenColors(theme.colors, theme.mode);
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 300;
  const row = direction === 'rtl' ? styles.rtl : styles.ltr;
  const leading = leadingTextStyle(direction);
  const panel = [
    styles.panel,
    { backgroundColor: theme.colors.surfaces.card, borderColor: colors.line }
  ];
  const monthlyDay = (day: number | null) =>
    day == null
      ? '—'
      : translateDynamic('coreFinance.accounts.identity.monthlyDay', { day });
  const fields: { icon: AppIconName; label: string; value: React.ReactNode }[] =
    [
      {
        icon: 'card',
        label: translate('coreFinance.accounts.name'),
        value: account.name
      },
      {
        icon: 'receipt',
        label: translate('coreFinance.accounts.identity.statement'),
        value: monthlyDay(account.statementDay)
      },
      {
        icon: 'calendar',
        label: translate('coreFinance.accounts.identity.due'),
        value: monthlyDay(account.paymentDueDay)
      }
    ];
  if (account.minimumPaymentMinor != null) {
    fields.push({
      icon: 'wallet',
      label: translate('coreFinance.accounts.identity.minimum'),
      value: (
        <CardAmount
          amount={account.minimumPaymentMinor}
          currencyCode={account.currencyCode}
          hidden={hidden}
          detail
        />
      )
    });
  }
  if (account.monthlyInterestRateBasisPoints != null) {
    fields.push({
      icon: 'trendUp',
      label: translate('coreFinance.accounts.identity.interest'),
      value: hidden
        ? '••••'
        : '\u2066' + account.monthlyInterestRateBasisPoints / 100 + '%\u2069'
    });
  }
  return (
    <>
      <AccountBankFace
        account={account}
        amount={account.creditLimitMinor ?? null}
        hidden={hidden}
      />
      <View style={[styles.heading, row]}>
        <StyledText
          accessibilityRole="header"
          variant="subtitle"
          style={[styles.title, { color: colors.ink }, leading]}
        >
          {translate('coreFinance.accounts.detailTitle')}
        </StyledText>
        {account.status !== 'closed' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate(
              'coreFinance.accounts.statement.editCard'
            )}
            style={[styles.edit, row]}
            onPress={() =>
              router.push({
                pathname: '/accounts/[id]/edit',
                params: { id: account.id, from: 'identity' }
              })
            }
          >
            <DesignIcon
              name="edit"
              size="sm"
              color={colors.action}
              decorative
            />
            <StyledText
              variant="subtitle"
              style={[styles.editText, { color: colors.action }]}
            >
              {translate('trust.edit')}
            </StyledText>
          </Pressable>
        )}
      </View>
      <View style={panel}>
        {fields.map(({ icon, label, value }, index) => (
          <View
            key={icon}
            style={[
              styles.field,
              row,
              index > 0 && [styles.divider, { borderColor: colors.line }]
            ]}
          >
            <DesignIcon
              name={icon}
              size="sm"
              color={colors.secondary}
              decorative
            />
            <View
              style={[
                styles.fieldContent,
                stacked ? styles.stacked : [styles.inline, row]
              ]}
            >
              <StyledText
                variant="caption"
                style={[
                  styles.label,
                  !stacked && styles.labelColumn,
                  { color: colors.secondary },
                  leading
                ]}
              >
                {label}
              </StyledText>
              {typeof value === 'string' ? (
                <StyledText
                  variant="subtitle"
                  style={[
                    styles.value,
                    !stacked && styles.valueColumn,
                    { color: colors.ink },
                    leading
                  ]}
                >
                  {value}
                </StyledText>
              ) : (
                <View style={[!stacked && styles.valueColumn, row]}>
                  {value}
                </View>
              )}
            </View>
          </View>
        ))}
      </View>
      <View style={[panel, styles.actions]}>
        <CardActionRow
          compact
          icon="calculator"
          label={translate('coreFinance.accounts.payoff.title')}
          onPress={() =>
            router.push({
              pathname: '/accounts/[id]/calculator',
              params: { id: account.id }
            })
          }
        />
        {account.status !== 'closed' && (
          <View style={[styles.divider, { borderColor: colors.line }]}>
            <CardActionRow
              compact
              icon={account.status === 'archived' ? 'wallet' : 'archive'}
              label={archiveLabel}
              accentColor={
                account.status === 'active' ? colors.expense : undefined
              }
              onPress={() =>
                router.push({
                  pathname: '/accounts/[id]/archive',
                  params: { id: account.id }
                })
              }
            />
          </View>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  ltr: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtl: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  heading: {
    marginTop: 4,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  title: { fontSize: 18, lineHeight: 27 },
  edit: {
    minHeight: 44,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5
  },
  editText: { fontSize: 14, lineHeight: 21 },
  panel: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 13,
    overflow: 'hidden'
  },
  field: { minHeight: 48, paddingVertical: 8, alignItems: 'center', gap: 9 },
  fieldContent: { flex: 1, minWidth: 0 },
  inline: { gap: 8, alignItems: 'center' },
  stacked: { gap: 3 },
  label: { fontSize: 13, lineHeight: 20 },
  labelColumn: { width: '36%' },
  value: { fontSize: 16, lineHeight: 24 },
  valueColumn: { flex: 1, minWidth: 0 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  actions: { marginTop: 7 }
});
