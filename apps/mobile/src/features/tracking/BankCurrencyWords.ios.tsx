import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import { translate, translateDynamic } from '@/localization/i18n';
import { copyBankSmsWord } from '@/services/platform/bank-sms-setup.ios';
import { useTheme } from '@/state/theme-context';
import { currencyWords } from './bank-currency-words';

export function BankCurrencyWords({ currencies }: { currencies: string[] }) {
  const { colors } = useTheme();
  if (!currencies.length) return null;
  return (
    <SurfaceCard style={styles.card}>
      <StyledText variant="subtitle">tracking.bankSms.currencyWords</StyledText>
      <StyledText variant="caption" style={{ color: colors.textSecondary }}>
        tracking.bankSms.currencyWordsHelp
      </StyledText>
      {currencies.map((currency) => (
        <View key={currency} style={styles.group}>
          {currencies.length > 1 && (
            <StyledText variant="caption" style={{ color: colors.textSecondary }}>
              {currency}
            </StyledText>
          )}
          {currencyWords(currency).map((word) => (
            <CopyWord key={word} word={word} />
          ))}
        </View>
      ))}
    </SurfaceCard>
  );
}

export function CopyWord({ word }: { word: string }) {
  const { colors } = useTheme();
  const [result, setResult] = useState<'copied' | 'copyFailed'>();
  return (
    <View style={styles.row}>
      <StyledText selectable variant="subtitle" style={styles.word}>
        {word}
      </StyledText>
      {result && (
        <StyledText
          variant="caption"
          accessibilityLiveRegion="polite"
          style={{ color: colors.textSecondary }}
        >
          {translate(`tracking.bankSms.${result}`)}
        </StyledText>
      )}
      <ActionButton
        variant="quiet"
        label="tracking.bankSms.copy"
        accessibilityLabel={translateDynamic('tracking.bankSms.copyWord', { word })}
        onPress={() =>
          void copyBankSmsWord(word).then(
            () => setResult('copied'),
            () => setResult('copyFailed')
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  group: { gap: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget
  },
  word: { flex: 1 }
});
