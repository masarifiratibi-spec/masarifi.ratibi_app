import { useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon, type DesignIconName } from '@/design-system/icons';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { translate, type MessageKey } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

type Instruction = { icon: DesignIconName; text: MessageKey };
type Section = { title: MessageKey; lines: Instruction[] };
type Reveal = (section: RefObject<View | null>) => void;

function instructions(modern: boolean): Section[] {
  const start: Instruction[] = [
    {
      icon: 'add',
      text: modern
        ? 'tracking.bankSms.triggerBodyModern'
        : 'tracking.bankSms.triggerBody'
    },
    { icon: 'feedback', text: 'tracking.bankSms.messageTrigger' },
    { icon: 'account', text: 'tracking.bankSms.bankFilter' }
  ];
  const finish: Instruction[] = [
    { icon: 'save', text: 'tracking.bankSms.actionFinish' },
    { icon: 'history', text: 'tracking.bankSms.testMessage' }
  ];
  if (modern)
    finish.unshift({
      icon: 'bolt',
      text: 'tracking.bankSms.runImmediatelyModern'
    });
  else start.push({ icon: 'bolt', text: 'tracking.bankSms.runImmediately' });
  return [
    { title: 'tracking.bankSms.triggerTitle', lines: start },
    {
      title: 'tracking.bankSms.actionTitle',
      lines: [
        {
          icon: 'add',
          text: modern
            ? 'tracking.bankSms.actionBodyModern'
            : 'tracking.bankSms.actionBody'
        },
        { icon: 'search', text: 'tracking.bankSms.actionName' },
        { icon: 'feedback', text: 'tracking.bankSms.actionInput' }
      ]
    },
    { title: 'tracking.bankSms.finishTitle', lines: finish }
  ];
}

export function BankSmsGuide({
  modern,
  currencies,
  open,
  onOpen,
  reveal
}: {
  modern: boolean;
  currencies: string[];
  open: number | null;
  onOpen: (section: number | null) => void;
  reveal: Reveal;
}) {
  const locale = usePreferenceStore((state) => state.locale);
  const [english, setEnglish] = useState(false);
  const sections = instructions(modern);
  const guideRef = useRef<View>(null);

  return (
    <View style={styles.guide} ref={guideRef} collapsable={false}>
      {locale === 'ar' && (
        <SwitchRow
          label="tracking.bankSms.englishLabels"
          value={english}
          onValueChange={setEnglish}
        />
      )}
      {sections.map((section, index) => (
        <GuideSection
          key={section.title}
          section={section}
          currencies={currencies}
          number={String(index + 1)}
          expanded={open === index}
          onToggle={() => onOpen(open === index ? null : index)}
          onContinue={index < sections.length - 1 ? () => {
            onOpen(index + 1);
            reveal(guideRef);
          } : undefined}
          showEnglish={locale === 'ar' && english}
          reveal={reveal}
        />
      ))}
    </View>
  );
}

function MessageFilter({ currencies, showEnglish, byPhrase, setByPhrase }: {
  currencies: string[];
  showEnglish: boolean;
  byPhrase: boolean;
  setByPhrase: (value: boolean) => void;
}) {
  const { colors } = useTheme();
  const options = ['tracking.bankSms.filterExample', 'tracking.bankSms.bySender'] as const;
  const hint = byPhrase ? 'tracking.bankSms.filterHint' : 'tracking.bankSms.senderHint';
  const examples = new Set(currencies);
  if (examples.has('EGP')) examples.add('ج.م');
  if (examples.has('SAR')) examples.add('ريال سعودي');
  return (
    <View style={styles.filter}>
      <View style={styles.options}>
        {options.map((key, index) => {
          const selected = byPhrase === (index === 0);
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => setByPhrase(index === 0)}
              style={[styles.option, {
                backgroundColor: selected ? colors.surfaces.brandSubtle : colors.surfaces.card,
                borderColor: selected ? colors.borders.selected : colors.borders.default
              }]}
            >
              {selected && <DesignIcon name="check" size="sm" decorative color={colors.content.link} />}
              <View style={styles.optionLabel}>
                <StyledText variant="subtitle">{translate(key)}</StyledText>
                {showEnglish && <StyledText variant="caption" style={styles.english}>{translate(key, 'en')}</StyledText>}
              </View>
            </Pressable>
          );
        })}
      </View>
      <StyledText accessibilityLiveRegion="polite">{translate(hint)}</StyledText>
      {showEnglish && <StyledText variant="caption" style={styles.english}>{translate(hint, 'en')}</StyledText>}
      {byPhrase && examples.size > 0 && (
        <View style={[styles.exampleText, { backgroundColor: colors.surfaces.inset }]}>
          <StyledText variant="caption">tracking.bankSms.filterExamples</StyledText>
          <View style={styles.keywords}>
            {Array.from(examples).map((word) => (
              <StyledText key={word} selectable variant="subtitle" style={{ color: colors.content.link }}>
                {word}
              </StyledText>
            ))}
          </View>
        </View>
      )}
      <StyledText variant="caption" style={{ color: colors.textSecondary }}>
        tracking.bankSms.multiple
      </StyledText>
    </View>
  );
}

function MessageInputSteps({ showEnglish }: { showEnglish: boolean }) {
  const { colors } = useTheme();
  const labels = [
    'tracking.bankSms.selectVariable',
    'tracking.bankSms.shortcutInput',
    'tracking.bankSms.messageContent'
  ] as const;
  return (
    <View
      style={[styles.inputSteps, { backgroundColor: colors.surfaces.inset }]}
    >
      {labels.map((label, index) => (
        <View key={label} style={styles.inputStep}>
          <StyledText variant="subtitle" style={{ color: colors.content.link }}>
            {String(index + 1)}
          </StyledText>
          <View style={styles.grow}>
            <StyledText variant="subtitle">{translate(label)}</StyledText>
            {showEnglish && (
              <StyledText
                variant="caption"
                style={[styles.english, { color: colors.textSecondary }]}
              >
                {translate(label, 'en')}
              </StyledText>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

function GuideSection({
  section,
  currencies,
  number,
  expanded,
  onToggle,
  onContinue,
  showEnglish,
  reveal
}: {
  section: Section;
  currencies: string[];
  number: string;
  expanded: boolean;
  onToggle: () => void;
  onContinue?: () => void;
  showEnglish: boolean;
  reveal: Reveal;
}) {
  const { colors } = useTheme();
  const [byPhrase, setByPhrase] = useState(true);
  const sectionRef = useRef<View>(null);
  const title = translate(section.title);
  return (
    <View ref={sectionRef} collapsable={false}>
      <SurfaceCard
        style={[
          styles.card,
          expanded && { borderColor: colors.borders.selected }
        ]}
      >
        <Pressable
          accessibilityLabel={`${number}. ${title}`}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => {
            onToggle();
            if (!expanded) reveal(sectionRef);
          }}
          style={styles.header}
        >
          <View
            style={[
              styles.number,
              {
                backgroundColor: expanded
                  ? colors.primary
                  : colors.surfaces.brandSubtle
              }
            ]}
          >
            <StyledText
              variant="subtitle"
              style={{
                color: expanded ? colors.textInverse : colors.content.link
              }}
            >
              {number}
            </StyledText>
          </View>
          <StyledText variant="subtitle" style={styles.grow}>
            {title}
          </StyledText>
          <View style={expanded && styles.rotated}>
            <DesignIcon
              name="chevronDown"
              size="sm"
              decorative
              color={colors.content.link}
            />
          </View>
        </Pressable>
        {expanded && (
          <View style={[styles.lines, { borderColor: colors.borders.subtle }]}>
            {section.lines.map(({ icon, text }) => (
              <View key={text}>
                <View style={styles.line}>
                  <DesignIcon
                    name={icon}
                    size="sm"
                    decorative
                    color={colors.content.link}
                  />
                  <View style={styles.grow}>
                    <StyledText>{translate(text)}</StyledText>
                    {showEnglish && (
                      <StyledText
                        variant="caption"
                        style={[
                          styles.english,
                          { color: colors.textSecondary }
                        ]}
                      >
                        {translate(text, 'en')}
                      </StyledText>
                    )}
                    {text === 'tracking.bankSms.actionInput' && (
                      <>
                        <MessageInputSteps showEnglish={showEnglish} />
                        <StyledText
                          variant="caption"
                          style={{ color: colors.textSecondary }}
                        >
                          tracking.bankSms.inputHint
                        </StyledText>
                      </>
                    )}
                  </View>
                </View>
                {text === 'tracking.bankSms.bankFilter' && (
                  <MessageFilter
                    currencies={currencies}
                    showEnglish={showEnglish}
                    byPhrase={byPhrase}
                    setByPhrase={setByPhrase}
                  />
                )}
              </View>
            ))}
            {onContinue && (
              <ActionButton
                variant="secondary"
                label="tracking.bankSms.continueGuide"
                onPress={onContinue}
              />
            )}
          </View>
        )}
      </SurfaceCard>
    </View>
  );
}

const styles = StyleSheet.create({
  guide: { gap: spacing.md },
  inputSteps: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.control,
    marginVertical: spacing.xs
  },
  inputStep: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md
  },
  card: { paddingVertical: 0 },
  header: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm
  },
  number: {
    minHeight: 30,
    minWidth: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rotated: { transform: [{ rotate: '180deg' }] },
  grow: { flex: 1, gap: spacing.xs },
  lines: {
    gap: spacing.md,
    paddingVertical: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth
  },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  english: { writingDirection: 'ltr', textAlign: 'left' },
  filter: { gap: spacing.sm, marginTop: spacing.sm },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  option: {
    flexGrow: 1,
    flexBasis: 130,
    justifyContent: 'center',
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.control
  },
  optionLabel: { flexShrink: 1, alignItems: 'center' },
  keywords: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  exampleText: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.control
  }
});
