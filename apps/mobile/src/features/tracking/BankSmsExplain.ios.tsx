import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FormField } from '@/design-system/components/forms/FormField';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { spacing } from '@/design-system/tokens';
import type { BankSmsExplanation } from '@/services/platform/bank-sms-bridge.ios';
import { explainBankSms } from '@/services/platform/bank-sms-setup.ios';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { CopyWord } from './BankCurrencyWords.ios';
import { describeBankSms } from './bank-sms-explanation';

type Names = Parameters<typeof describeBankSms>[1];

// The pasted text lives in this component only and goes away with it.
export function BankSmsExplain({ names }: { names: Names }) {
  const { colors } = useTheme();
  const [text, setText] = useState('');
  const [result, setResult] = useState<BankSmsExplanation>();
  const [state, setState] = useState<'busy' | 'failed'>();
  async function explain() {
    setState('busy');
    setResult(undefined);
    try {
      setResult(await explainBankSms(text));
      setState(undefined);
    } catch {
      setState('failed');
    }
  }
  return (
    <SurfaceCard style={styles.card}>
      <StyledText variant="subtitle">tracking.explain.title</StyledText>
      <FormField
        multiline
        label="tracking.explain.paste"
        helperText="tracking.explain.private"
        value={text}
        maxLength={2000}
        autoCorrect={false}
        editable={state !== 'busy'}
        style={styles.input}
        onChangeText={(value) => {
          setText(value);
          setResult(undefined);
          setState(undefined);
        }}
      />
      <ActionButton
        variant="secondary"
        label="tracking.explain.check"
        loading={state === 'busy'}
        disabled={!text.trim()}
        onPress={() => void explain()}
      />
      {state === 'failed' && (
        <StyledText accessibilityRole="alert">tracking.explain.failed</StyledText>
      )}
      {result && (
        <>
          {result.currencyWord && (
            <>
              <StyledText variant="caption" style={{ color: colors.textSecondary }}>
                tracking.explain.word
              </StyledText>
              <CopyWord key={result.currencyWord} word={result.currencyWord} />
            </>
          )}
          <BankSmsDescription result={result} names={names} />
        </>
      )}
    </SurfaceCard>
  );
}

export function BankSmsDescription({ result, names }: { result: BankSmsExplanation; names: Names }) {
  const locale = usePreferenceStore((state) => state.locale);
  const hidden = usePreferenceStore((state) => state.hideBalances);
  return describeBankSms(result, names, locale, hidden).map((line) => (
    <StyledText key={line} accessibilityLiveRegion="polite">{line}</StyledText>
  ));
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  input: { minHeight: spacing.xl * 3, textAlignVertical: 'top' }
});
