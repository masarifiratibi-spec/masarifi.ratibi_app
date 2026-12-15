import React, { useId } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { StyledText } from '@/components/StyledText';
import {
  layoutDirectionStyle,
  leadingTextStyle
} from '@/design-system/direction';
import { DesignIcon, type AppIconName } from '@/design-system/icons';
import { colorTokens } from '@/design-system/tokens';
import type { Account, AccountType } from '@/domain/core-finance';
import { translate, translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { CardAmount } from './CardAmount';
import { formatCardAmount } from './credit-card-statement-presentation';

const finishes: Record<
  AccountType,
  { start: string; end: string; icon?: AppIconName }
> = {
  credit_card: { start: colorTokens.teal[700], end: colorTokens.teal[950] },
  debit_card: { start: colorTokens.status.info, end: colorTokens.ink[900] },
  bank: {
    start: colorTokens.onboarding.start,
    end: colorTokens.teal[950],
    icon: 'account'
  },
  cash: {
    start: colorTokens.bronze[700],
    end: colorTokens.ink[900],
    icon: 'salary'
  },
  wallet: {
    start: colorTokens.teal[600],
    end: colorTokens.ink[900],
    icon: 'wallet'
  },
  savings: {
    start: colorTokens.financial.savings,
    end: colorTokens.ink[900],
    icon: 'savings'
  },
  other: {
    start: colorTokens.ink[700],
    end: colorTokens.ink[900],
    icon: 'category'
  }
};

const contours = Array.from({ length: 24 }, (_, index) => {
  const x = index * 7.5;
  return `M ${x - 168} -15 C ${x - 78} 40 ${x - 27} 71 ${x - 24} 114 S ${x - 54} 182 ${x - 113} 208`;
}).join(' ');

function FaceArt({ type }: { type: AccountType }) {
  const paintId = 'accountFace' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const { start, end } = finishes[type];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 356 181"
        preserveAspectRatio="none"
        accessible={false}
      >
        <Defs>
          <LinearGradient id={paintId} x1="0%" y1="0%" x2="100%" y2="55%">
            <Stop offset="0" stopColor={start} />
            <Stop offset="1" stopColor={end} />
          </LinearGradient>
        </Defs>
        <Rect width={356} height={181} fill={`url(#${paintId})`} />
        <Path
          d={contours}
          stroke={colorTokens.teal[300]}
          strokeOpacity={0.34}
          strokeWidth={0.8}
          fill="none"
        />
      </Svg>
    </View>
  );
}

function FaceMark({ type }: { type: AccountType }) {
  const icon = finishes[type].icon;
  return icon ? (
    <DesignIcon
      name={icon}
      decorative
      size="lg"
      color={colorTokens.bronze[300]}
    />
  ) : (
    <Svg width={37} height={29} viewBox="0 0 38 30" accessible={false}>
      <Rect
        x={0.6}
        y={0.6}
        width={36.8}
        height={28.8}
        rx={5}
        fill={colorTokens.bronze[300]}
        stroke={colorTokens.bronze[500]}
      />
      <Path
        d="M11 1v8l4 4h8l4-4V1m-16 28v-8l4-4h8l4 4v8M1 15h10m16 0h10M15 13v4m8-4v4"
        fill="none"
        stroke={colorTokens.bronze[700]}
        strokeWidth={1.1}
      />
    </Svg>
  );
}

export function AccountBankFace({
  account,
  amount,
  hidden,
  trackingLabel,
  onOpen
}: {
  account: Account;
  amount: number | null;
  hidden: boolean;
  trackingLabel?: string | null;
  onOpen?: () => void;
}) {
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const { fontScale } = useWindowDimensions();
  const isCredit = account.type === 'credit_card';
  const typeLabel = translate(`coreFinance.accountType.${account.type}`);
  const label = translate(
    isCredit
      ? 'coreFinance.accounts.setup.creditLimit'
      : 'coreFinance.accounts.balanceCurrent'
  );
  const row = direction === 'rtl' ? styles.rtl : styles.ltr;
  const identity =
    !isCredit && account.institution
      ? typeLabel + ' · ' + account.institution
      : typeLabel;
  const identifier = account.lastFour
    ? '\u2066•••• ' + account.lastFour + '\u2069'
    : '';
  const amountLabel = formatCardAmount(
    amount,
    account.currencyCode,
    hidden,
    locale
  ).accessibilityLabel;
  const faceStyle = [
    styles.face,
    { backgroundColor: finishes[account.type].end },
    fontScale >= 1.4 && styles.largeFace
  ];
  const content = (
    <>
      <FaceArt type={account.type} />
      <View style={[styles.line, row]}>
        <View style={styles.labelBlock}>
          <StyledText
            variant="caption"
            style={[styles.lightText, leadingTextStyle(direction)]}
          >
            {label}
          </StyledText>
          <View testID="account-face-amount" style={row}>
            <CardAmount
              amount={amount}
              hidden={hidden}
              currencyCode={account.currencyCode}
              headline
              inverse
            />
          </View>
        </View>
        <FaceMark type={account.type} />
      </View>
      <View style={[styles.line, styles.bottom, row]}>
        <View style={styles.labelBlock}>
          {!isCredit && (
            <StyledText
              variant="subtitle"
              style={[styles.name, leadingTextStyle(direction)]}
            >
              {account.name}
            </StyledText>
          )}
          {onOpen ? (
            <View style={[styles.detailLink, row]}>
              <StyledText variant="caption" style={[styles.lightText, leadingTextStyle(direction)]}>
                {translate('coreFinance.accounts.setup.cardBasics')}
              </StyledText>
              <DesignIcon
                name="chevronEnd"
                direction={direction}
                decorative
                color={colorTokens.sand[200]}
                size="sm"
              />
            </View>
          ) : (
            <StyledText variant="caption" style={[styles.lightText, leadingTextStyle(direction)]}>
              {identity}
            </StyledText>
          )}
        </View>
        {identifier ? (
          <StyledText variant="subtitle" style={styles.digits}>
            {identifier}
          </StyledText>
        ) : null}
      </View>
    </>
  );
  return onOpen ? (
    <Pressable
      accessibilityRole="button"
      testID="credit-card-identity-button"
      accessibilityLabel={translateDynamic(
        'coreFinance.accounts.journey.openCard',
        { name: account.name }
      )}
      accessibilityValue={{ text: label + ' · ' + amountLabel }}
      onPress={onOpen}
      style={({ pressed }) => [faceStyle, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  ) : (
    <View
      accessible
      testID={isCredit ? 'credit-card-identity-face' : 'account-detail-hero'}
      accessibilityLabel={[
        account.name,
        identity,
        identifier,
        label,
        amountLabel,
        trackingLabel
      ]
        .filter(Boolean)
        .join(', ')}
      style={faceStyle}
    >
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  face: {
    alignSelf: 'stretch',
    minHeight: 181,
    padding: 20,
    borderRadius: 17,
    overflow: 'hidden',
    justifyContent: 'space-between',
    gap: 20
  },
  largeFace: { minHeight: 218 },
  ltr: { ...layoutDirectionStyle('ltr'), flexDirection: 'row' },
  rtl: { ...layoutDirectionStyle('ltr'), flexDirection: 'row-reverse' },
  line: { alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  bottom: { alignItems: 'flex-end', flexWrap: 'wrap' },
  detailLink: { alignItems: 'center', gap: 4 },
  labelBlock: { flexGrow: 1, flexShrink: 1, minWidth: 80 },
  lightText: { color: colorTokens.sand[200], fontSize: 13, lineHeight: 20 },
  name: { color: colorTokens.surface.white },
  digits: {
    color: colorTokens.surface.white,
    fontSize: 19,
    lineHeight: 26,
    letterSpacing: 1.2,
    writingDirection: 'ltr',
    fontVariant: ['tabular-nums']
  },
  pressed: { opacity: 0.9 }
});
