import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon } from '@/design-system/icons';
import { minTouchTarget, spacing } from '@/design-system/tokens';
import { translate, translateDynamic } from '@/localization/i18n';
import { useTheme } from '@/state/theme-context';
import type { LocalItemMeaning } from './LocalTrackingItems';

export function BankSmsLearnedWords({ words, onForget }: {
  words: { phrase: string; meaning: LocalItemMeaning }[];
  onForget: (phrase: string) => Promise<void>;
}) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!words.length) return null;
  async function forget(phrase: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try { await onForget(phrase); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return (
    <SurfaceCard style={styles.card}>
      <StyledText variant="subtitle">tracking.local.learned</StyledText>
      <StyledText variant="caption" style={{ color: colors.textSecondary }}>
        tracking.local.learnedHelp
      </StyledText>
      {words.map(({ phrase, meaning }) => (
        <View key={phrase} style={styles.row}>
          <View style={styles.word}>
            <StyledText>{phrase}</StyledText>
            <StyledText variant="caption" style={{ color: colors.textSecondary }}>
              {translate(`tracking.local.choice.${meaning}`)}
            </StyledText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translateDynamic('tracking.local.forget', { phrase })}
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => void forget(phrase)}
            style={styles.remove}
          >
            <DesignIcon decorative name="trash" color={colors.textSecondary} size="md" />
          </Pressable>
        </View>
      ))}
      {failed && <StyledText accessibilityRole="alert">tracking.local.failed</StyledText>}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  word: { flex: 1 },
  remove: {
    minWidth: minTouchTarget,
    minHeight: minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
