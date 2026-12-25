import { useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SwitchRow } from '@/design-system/components/forms/SelectionControls';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { DesignIcon, type DesignIconName } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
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
    finish.unshift(
      { icon: 'bolt', text: 'tracking.bankSms.runImmediatelyModern' },
      { icon: 'lock', text: 'tracking.bankSms.runLockedModern' }
    );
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
  open,
  onOpen,
  reveal
}: {
  modern: boolean;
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
          modern={modern}
          section={section}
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

function MessageInputSteps({ modern, showEnglish }: { modern: boolean; showEnglish: boolean }) {
  const { colors } = useTheme();
  const labels = [
    'tracking.bankSms.selectVariable',
    modern ? 'tracking.bankSms.messageVariable' : 'tracking.bankSms.shortcutInput',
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
  modern,
  section,
  number,
  expanded,
  onToggle,
  onContinue,
  showEnglish,
  reveal
}: {
  modern: boolean;
  section: Section;
  number: string;
  expanded: boolean;
  onToggle: () => void;
  onContinue?: () => void;
  showEnglish: boolean;
  reveal: Reveal;
}) {
  const { colors } = useTheme();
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
                        <MessageInputSteps modern={modern} showEnglish={showEnglish} />
                        {modern && (
                          <StyledText variant="caption" style={{ color: colors.textSecondary }}>
                            tracking.bankSms.messageVariableHelp
                          </StyledText>
                        )}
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
  english: { writingDirection: 'ltr', textAlign: 'left' }
});
