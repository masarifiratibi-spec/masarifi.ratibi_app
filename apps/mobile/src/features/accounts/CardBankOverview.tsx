import React from 'react';
import { StyleSheet, View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { layoutDirectionStyle } from '@/design-system/direction';
import { spacing } from '@/design-system/tokens';
import type { Account } from '@/domain/core-finance';
import { translate } from '@/localization/i18n';
import type { CreditCardStatementResponse } from '@/services/contracts/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { CardAmount } from './CardAmount';
import { AccountBankFace } from './AccountBankFace';

export function CardBankOverview({
  account,
  statement,
  projectedBalance,
  hidden,
  onIdentity,
  onTogglePrivacy
}: {
  account: Account;
  statement?: CreditCardStatementResponse;
  projectedBalance: number | null;
  hidden: boolean;
  onIdentity: () => void;
  onTogglePrivacy?: () => void;
}) {
  const direction = usePreferenceStore((s) => s.direction);
  const row = direction === 'rtl' ? styles.rtl : styles.ltr;
  const theme = useTheme();
  const balance = statement ? statement.signedConfirmedMinor : projectedBalance;
  const limit = (statement ? statement.configuredCreditLimitMinor : account.creditLimitMinor) ?? null;
  const usage =
    !hidden && balance !== null && limit !== null && limit > 0
      ? Math.round(Math.max(0, Math.min(1, -balance / limit)) * 100)
      : null;
  const money = (amount: number | null) => (
    <CardAmount
      amount={amount}
      currencyCode={account.currencyCode}
      hidden={hidden}
    />
  );
  return (
    <View testID="credit-card-overview">
      <AccountBankFace account={account} amount={limit} hidden={hidden} onOpen={onIdentity} />
      <View style={styles.capacity}>
        <View style={[styles.line, row]}>
          <StyledText variant="body">
            {translate(
              hidden || balance === null
                ? 'coreFinance.accounts.statement.cardBalance'
                : balance > 0
                  ? 'coreFinance.accounts.statement.currentCredit'
                  : 'coreFinance.accounts.statement.currentDebt'
            )}
          </StyledText>
          {money(balance === null ? null : Math.abs(balance))}
        </View>
        {usage !== null ? (
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: usage }}
            accessibilityLabel={translate(
              'coreFinance.accounts.statement.limitUsage'
            )}
            style={[
              styles.track,
              row,
              { backgroundColor: theme.colors.borders.default }
            ]}
          >
            <View
              style={[
                styles.fill,
                {
                  width: `${usage}%`,
                  backgroundColor: theme.colors.content.link
                }
              ]}
            />
          </View>
        ) : null}
        {limit !== null ? (
          <View style={[styles.captionLine, row]}>
            <StyledText variant="caption">
              {translate('coreFinance.accounts.statement.availableCredit')}
            </StyledText>
            {money(statement?.estimatedAvailableMinor ?? null)}
            <StyledText variant="caption">
              {translate('coreFinance.accounts.journey.ofLimit')}
            </StyledText>
            {money(limit)}
          </View>
        ) : null}
        {!hidden && (statement?.overLimitMinor ?? 0) > 0 ? (
          <View style={[styles.captionLine, row]}>
            <StyledText variant="caption">
              {translate('coreFinance.accounts.statement.overLimit')}
            </StyledText>
            {money(statement?.overLimitMinor ?? null)}
          </View>
        ) : null}
        {onTogglePrivacy ? (
          <ActionButton
            label={translate(
              hidden
                ? 'coreFinance.accounts.statement.revealAmounts'
                : 'coreFinance.accounts.statement.hideAmounts'
            )}
            variant="quiet"
            onPress={onTogglePrivacy}
          />
        ) : null}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  ltr: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtl: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  line: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md
  },
  captionLine: { alignItems: 'baseline', flexWrap: 'wrap', gap: spacing.xs },
  capacity: { paddingVertical: spacing.lg, gap: spacing.sm },
  track: { height: 5, borderRadius: 5, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 }
});
