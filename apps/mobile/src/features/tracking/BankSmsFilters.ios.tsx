import { Pressable, StyleSheet, View } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { FormField } from '@/design-system/components/forms/FormField';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { translate } from '@/localization/i18n';
import type { BankSmsAccountChoice } from '@/services/platform/bank-sms-bridge.ios';
import { useTheme } from '@/state/theme-context';
import { BankCurrencyWords } from './BankCurrencyWords.ios';
import { currencyOfWord } from './bank-currency-words';

// A worksheet for Shortcuts, never a routing rule or a persisted bank message.
export type FilterDraft = { sender: string; phrase: string };
type Props = { filters: FilterDraft[] } & (
  | { summary: true }
  | {
      summary?: false;
      accounts: BankSmsAccountChoice[];
      onChange: (next: FilterDraft[]) => void;
    }
);

function overlaps(a: FilterDraft, b: FilterDraft) {
  const x = a.phrase.trim().toLowerCase();
  const y = b.phrase.trim().toLowerCase();
  if (!x || !y) return false;
  const sender = a.sender.trim().toLowerCase();
  const other = b.sender.trim().toLowerCase();
  const first = currencyOfWord(x);
  const second = currencyOfWord(y);
  // A bank writes its currency one way, so two spellings are two separate rules.
  if (first && first === second && x !== y) return false;
  return (
    (!sender || !other || sender === other) &&
    (x.includes(y) || y.includes(x) || Boolean(first) !== Boolean(second))
  );
}

export function BankSmsFilters(props: Props) {
  const { colors } = useTheme();
  const { filters } = props;
  const muted = { color: colors.textSecondary };
  if (props.summary) {
    const entries = filters.filter(
      (row) => row.phrase.trim() || row.sender.trim()
    );
    if (!entries.length) return null;
    return (
      <SurfaceCard style={styles.group}>
        <StyledText variant="subtitle">tracking.bankSms.yourRules</StyledText>
        {entries.map(({ sender, phrase }, i) => (
          <View key={i} style={styles.entry}>
            {sender.trim() && (
              <StyledText variant="caption">
                {translate('tracking.bankSms.bySender')} · {sender.trim()}
              </StyledText>
            )}
            {!sender.trim() && (
              <StyledText variant="caption" style={muted}>
                tracking.bankSms.anySender
              </StyledText>
            )}
            {phrase.trim() && (
              <StyledText
                selectable
                variant="subtitle"
                style={{ color: colors.content.link }}
              >
                {phrase.trim()}
              </StyledText>
            )}
          </View>
        ))}
        <StyledText variant="caption" style={muted}>
          tracking.bankSms.copyRules
        </StyledText>
      </SurfaceCard>
    );
  }
  const currencies = new Set(
    props.accounts.filter((a) => a.automaticRouting).map((a) => a.currency)
  );
  const examples = [
    ...(currencies.has('SAR') ? ['SAR', 'POS', 'مدى POS ابل-باي', 'شراء SAR'] : []),
    ...(currencies.has('EGP') ? ['EGP', 'تم خصم', 'شراء بمبلغ'] : []),
    'Card purchase'
  ];
  const patch = (index: number, change: Partial<FilterDraft>) =>
    props.onChange(
      filters.map((row, i) => (i === index ? { ...row, ...change } : row))
    );
  return (
    <View style={styles.group}>
      <BankCurrencyWords currencies={[...currencies]} />
      {filters.map((row, index) => (
        <SurfaceCard key={index} style={styles.group}>
          <View style={styles.header}>
            <StyledText variant="subtitle">
              {translate('tracking.bankSms.rule')} {index + 1}
            </StyledText>
            {filters.length > 1 && (
              <ActionButton
                variant="quiet"
                label="tracking.bankSms.removeRule"
                onPress={() =>
                  props.onChange(filters.filter((_, i) => i !== index))
                }
              />
            )}
          </View>
          <FormField
            label={translate('tracking.bankSms.bySender')}
            value={row.sender}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={40}
            placeholder={translate('tracking.bankSms.senderSample')}
            onChangeText={(sender) => patch(index, { sender })}
          />
          <FormField
            label={translate('tracking.bankSms.filterExample')}
            value={row.phrase}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={48}
            placeholder={examples[0]}
            onChangeText={(phrase) => patch(index, { phrase })}
          />
          <StyledText variant="caption" style={muted}>
            tracking.bankSms.phraseExamples
          </StyledText>
          <View style={styles.examples}>
            {examples.map((phrase) => (
              <Pressable
                key={phrase}
                accessibilityRole="button"
                accessibilityState={{ selected: row.phrase === phrase }}
                onPress={() => patch(index, { phrase })}
                style={[
                  styles.example,
                  {
                    backgroundColor: colors.surfaces.brandSubtle,
                    borderColor:
                      row.phrase === phrase
                        ? colors.borders.selected
                        : colors.borders.subtle
                  }
                ]}
              >
                <StyledText style={{ color: colors.content.link }}>
                  {phrase}
                </StyledText>
              </Pressable>
            ))}
          </View>
          {!!row.phrase.trim() && !row.sender.trim() && (
            <StyledText variant="caption" style={muted}>
              tracking.bankSms.anySender
            </StyledText>
          )}
          {filters.slice(0, index).some((other) => overlaps(row, other)) && (
            <StyledText
              accessibilityRole="alert"
              style={{ color: colors.status.danger }}
            >
              tracking.bankSms.overlap
            </StyledText>
          )}
        </SurfaceCard>
      ))}
      <ActionButton
        variant="secondary"
        label="tracking.bankSms.addRule"
        onPress={() => props.onChange([...filters, { sender: '', phrase: '' }])}
      />
      <StyledText variant="subtitle">tracking.bankSms.manyBanks</StyledText>
      <StyledText style={muted}>tracking.bankSms.manyBanksHelp</StyledText>
      <StyledText variant="caption" style={muted}>
        tracking.bankSms.multiple
      </StyledText>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  examples: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  entry: { gap: spacing.xs },
  example: {
    minHeight: minTouchTarget,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  }
});
