import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, {
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop
} from 'react-native-svg';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { colorTokens, spacing } from '@/design-system/tokens';
import type { Account } from '@/domain/core-finance';
import { translate, translateDynamic } from '@/localization/i18n';
import type { CreditCardStatementResponse } from '@/services/contracts/core-finance-service';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { CardAmount } from './CardAmount';
import { formatCardAmount } from './credit-card-statement-presentation';

const contours = Array.from({ length: 22 }, (_, i) => 50 + i * 10);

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
  const locale = usePreferenceStore((s) => s.locale);
  const { fontScale } = useWindowDimensions();
  const row = direction === 'rtl' ? styles.rtl : styles.ltr;
  const theme = useTheme();
  const balance = statement ? statement.signedConfirmedMinor : projectedBalance;
  const limit = statement
    ? statement.configuredCreditLimitMinor
    : account.creditLimitMinor;
  const limitLabel = translate('coreFinance.accounts.setup.creditLimit');
  const limitDisplay = formatCardAmount(limit, account.currencyCode, hidden, locale);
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
      <Pressable
        testID="credit-card-identity-button"
        accessibilityRole="button"
        accessibilityLabel={translateDynamic(
          'coreFinance.accounts.journey.openCard',
          { name: account.name }
        )}
        accessibilityValue={{
          text: `${limitLabel} · ${limitDisplay.accessibilityLabel}`
        }}
        onPress={onIdentity}
        style={({ pressed }) => [
          styles.bank,
          fontScale >= 1.4 && { minHeight: 135 * fontScale },
          pressed && styles.pressed
        ]}
      >
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        >
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 380 192"
            preserveAspectRatio="none"
            accessible={false}
          >
            <Defs>
              <LinearGradient id="bankFace" x1="0%" y1="0%" x2="100%" y2="82%">
                <Stop offset="0" stopColor={colorTokens.teal[700]} />
                <Stop offset="0.64" stopColor={colorTokens.teal[900]} />
                <Stop offset="1" stopColor={colorTokens.teal[950]} />
              </LinearGradient>
            </Defs>
            <Rect width="380" height="192" fill="url(#bankFace)" />
            <G rotation={35} originX={-44} originY={104}>
              {contours.map((r) => (
                <Ellipse
                  key={r}
                  cx={-44}
                  cy={104}
                  rx={r}
                  ry={r * 0.64}
                  stroke={colorTokens.teal[300]}
                  strokeOpacity={0.24}
                  strokeWidth={0.8}
                  fill="none"
                />
              ))}
            </G>
          </Svg>
        </View>
        <View style={[styles.line, styles.bankHeader, row]}>
          <View style={styles.bankLimit}>
            <StyledText
              variant="caption"
              style={[styles.white, leadingTextStyle(direction)]}
            >
              {limitLabel}
            </StyledText>
            <View style={row}>
              <CardAmount
                amount={limit}
                currencyCode={account.currencyCode}
                hidden={hidden}
                headline
                inverse
              />
            </View>
          </View>
          <Svg width={36} height={28} viewBox="0 0 36 28" accessible={false}>
            <Rect
              x={1}
              y={1}
              width={34}
              height={26}
              rx={5}
              fill={colorTokens.bronze[300]}
              stroke={colorTokens.bronze[500]}
            />
            <Path
              d="M1 14H10 M26 14H35 M10 1V9L13 12V17L10 20V27 M26 1V9L23 12V17L26 20V27 M13 12H23 M13 17H23"
              stroke={colorTokens.bronze[700]}
              fill="none"
            />
          </Svg>
        </View>
        <View style={[styles.line, row]}>
          <StyledText variant="caption" style={styles.white}>
            {translate('coreFinance.accounts.setup.cardBasics')}{' '}
            {direction === 'rtl' ? '‹' : '›'}
          </StyledText>
          {account.lastFour ? (
            <StyledText variant="subtitle" style={styles.digits}>
              {'\u2066•••• ' + account.lastFour + '\u2069'}
            </StyledText>
          ) : null}
        </View>
      </Pressable>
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
  bank: {
    backgroundColor: colorTokens.teal[900],
    aspectRatio: 1.94,
    minHeight: 154,
    borderRadius: 20,
    padding: 20,
    overflow: 'hidden',
    justifyContent: 'space-between'
  },
  bankHeader: { alignItems: 'flex-start' },
  bankLimit: { flex: 1, minWidth: 0, gap: 1 },
  pressed: { opacity: 0.9 },
  white: { color: colorTokens.surface.white },
  digits: {
    writingDirection: 'ltr',
    color: colorTokens.surface.white,
    letterSpacing: 2,
    fontVariant: ['tabular-nums']
  },
  capacity: { paddingVertical: spacing.lg, gap: spacing.sm },
  track: { height: 5, borderRadius: 5, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 5 }
});
