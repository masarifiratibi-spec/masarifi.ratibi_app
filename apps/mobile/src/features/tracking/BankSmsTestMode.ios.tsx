import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { spacing } from '@/design-system/tokens';
import type { readBankSmsSetup } from '@/services/platform/bank-sms-setup.ios';
import { setBankSmsTest } from '@/services/platform/bank-sms-setup.ios';
import { useTheme } from '@/state/theme-context';
import { BankSmsDescription } from './BankSmsExplain.ios';

type Setup = Awaited<ReturnType<typeof readBankSmsSetup>>;

export function BankSmsTestMode({ setup, onChanged }: {
  setup: Setup;
  onChanged: () => Promise<unknown>;
}) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { until, received, outcome, detail } = setup.test ?? {};
  // The native side ends the test. Read it again then so the switch follows.
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => void onChanged(), Math.max(0, until - Date.now()) + 500);
    return () => clearTimeout(timer);
  }, [until, onChanged]);
  async function change(enabled: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      await setBankSmsTest(enabled);
      await onChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SurfaceCard style={styles.card}>
      <SwitchRow
        label="tracking.test.title"
        value={Boolean(until)}
        disabled={busy}
        onValueChange={(enabled) => void change(enabled)}
      />
      <StyledText variant="caption" style={{ color: colors.textSecondary }}>
        tracking.test.help
      </StyledText>
      {until ? (
        <StyledText accessibilityLiveRegion="polite">tracking.test.waiting</StyledText>
      ) : received && outcome ? (
        <>
          <StyledText variant="subtitle" accessibilityLiveRegion="polite">tracking.test.arrived</StyledText>
          <BankSmsDescription result={detail ?? { outcome }} names={setup} />
          <StyledText variant="caption" style={{ color: colors.textSecondary }}>
            tracking.test.notSaved
          </StyledText>
        </>
      ) : null}
      {failed && <StyledText accessibilityRole="alert">tracking.local.failed</StyledText>}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({ card: { gap: spacing.sm } });
