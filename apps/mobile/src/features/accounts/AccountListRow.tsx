import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  DesignIcon,
  IconBadge,
  type AppIconName,
  type IconBadgeTone
} from '@/design-system/icons';
import { layoutDirectionStyle } from '@/design-system/direction';
import { accountScreenColors } from '@/design-system/tokens';
import { editorialFontFamilyForLocale } from '@/design-system/typography';
import { AccountCardBadge } from './AccountCardBadge';
import { accountCardKind, accountCardLabel } from '@/localization/messages/accounts-list';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import type { AccountType } from '@/domain/core-finance';
import { AccountListMoney } from './AccountListMoney';
import type { AccountPresentation } from './account-presentation';

const accountMarks: Record<
  AccountType,
  { icon: AppIconName; tone: IconBadgeTone }
> = {
  bank: { icon: 'account', tone: 'primary' },
  cash: { icon: 'salary', tone: 'accent' },
  credit_card: { icon: 'card', tone: 'info' },
  debit_card: { icon: 'card', tone: 'neutral' },
  wallet: { icon: 'wallet', tone: 'transfer' },
  savings: { icon: 'savings', tone: 'success' },
  other: { icon: 'category', tone: 'neutral' }
};

export function AccountListRow({
  item,
  stacked,
  onPress
}: {
  item: AccountPresentation;
  stacked: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const palette = accountScreenColors(theme.colors, theme.mode);
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const rtl = direction === 'rtl';
  const row = rtl ? 'row-reverse' : 'row';
  const { account, balanceMinor, balanceState } = item;
  const mark = accountMarks[account.type];
  const hidden = balanceState === 'hidden';
  const negative = !hidden && balanceMinor !== null && balanceMinor < 0;
  const maskedNumber = account.lastFour
    ? `•••• ${account.lastFour}`
    : undefined;
  const emphasizeNumber = account.status === 'archived' || account.status === 'closed';
  const defaultLabel = account.isDefault
    ? translate('coreFinance.accounts.default', locale)
    : undefined;
  const spokenBalance = hidden
    ? translate('designSystem.privacy.hidden', locale)
    : balanceMinor === null
      ? translate('coreFinance.accounts.balanceUnknown', locale)
      : formatMinorAmount(balanceMinor, account.currencyCode, locale);
  const markText = locale === 'ar' ? accountCardKind(account.type) : undefined;
  const cardLabel = accountCardLabel(account.type, locale);
  const typeLabel = translate(`coreFinance.accountType.${account.type}`, locale);
  const metadata = [maskedNumber, defaultLabel].filter(Boolean);
  return (
    <Pressable
      testID="account-row"
      accessibilityRole="button"
      accessibilityLabel={[
        account.name,
        cardLabel ?? typeLabel,
        ...metadata,
        spokenBalance
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          flexDirection: row,
          borderColor: palette.line,
          backgroundColor: pressed
            ? theme.colors.interactions.quietPressed
            : theme.colors.surfaces.card
        }
      ]}
    >
      <IconBadge
        testID={`account-type-icon-${account.type}`}
        icon={mark.icon}
        tone={mark.tone}
        size="sm"
        label=""
        decorative
      />
      <View
        style={[
          styles.body,
          {
            flexDirection: stacked ? 'column' : row,
            alignItems: stacked ? (rtl ? 'flex-end' : 'flex-start') : 'center'
          }
        ]}
      >
        <View
          style={[
            styles.identity,
            !stacked && styles.expand,
            { alignItems: rtl ? 'flex-end' : 'flex-start' }
          ]}
        >
          <Text
            numberOfLines={stacked ? undefined : 2}
            style={{
              color: palette.ink,
              fontSize: 16,
              lineHeight: 24,
              includeFontPadding: false,
              fontFamily: editorialFontFamilyForLocale(locale, 600),
              textAlign: rtl ? 'right' : 'left',
              writingDirection: direction
            }}
          >
            {account.name}
          </Text>
          {cardLabel || metadata.length ? (
            <View style={[styles.meta, { flexDirection: row }]}>
              {cardLabel ? (
                <Text style={{
                  color: palette.secondary,
                  fontFamily: editorialFontFamilyForLocale(locale, 400),
                  fontSize: 13,
                  lineHeight: 21,
                  writingDirection: direction
                }}>
                  {typeLabel}
                </Text>
              ) : null}
              {markText ? <AccountCardBadge kind={markText} /> : null}
              {metadata.map((label) => (
                <Text
                  key={label}
                  style={{
                    writingDirection:
                      label === maskedNumber ? 'ltr' : direction,
                    ...(emphasizeNumber && label === maskedNumber
                      ? { color: palette.ink, fontSize: 16, lineHeight: 24 }
                      : { color: palette.secondary, fontSize: 14, lineHeight: 21 }),
                    includeFontPadding: false,
                    fontFamily: editorialFontFamilyForLocale(locale, 400)
                  }}
                >
                  {label}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
        <View style={!stacked && styles.balance}>
          <AccountListMoney
            balanceMinor={balanceMinor}
            currencyCode={account.currencyCode}
            hidden={hidden}
            color={negative ? palette.expense : palette.ink}
            unitColor={negative ? palette.expense : palette.secondary}
          />
        </View>
      </View>
      <DesignIcon
        name="chevronEnd"
        label={account.name}
        direction={direction}
        size="xs"
        color={palette.secondary}
        decorative
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    ...layoutDirectionStyle('ltr'),
    alignItems: 'center',
    minHeight: 74,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 9,
    borderWidth: 1,
    borderRadius: 14,
    marginBottom: 8
  },
  body: { flex: 1, minWidth: 0, gap: 4 },
  identity: { minWidth: 0, maxWidth: '100%' },
  expand: { flex: 1 },
  balance: { maxWidth: '61%' },
  meta: { columnGap: 6, rowGap: 3, flexWrap: 'wrap', alignItems: 'center', maxWidth: '100%' }
});
