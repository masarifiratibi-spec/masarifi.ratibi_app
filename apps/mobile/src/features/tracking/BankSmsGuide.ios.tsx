import { useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { StyledText } from '@/components/StyledText';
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
  const numbers = new Intl.NumberFormat(
    locale === 'ar' ? 'ar-u-nu-arab' : locale
  );

  return (
    <View style={styles.guide}>
      {instructions(modern).map((section, index) => (
        <GuideSection
          key={section.title}
          section={section}
          number={numbers.format(index + 1)}
          expanded={open === index}
          onToggle={() => onOpen(open === index ? null : index)}
          showEnglish={locale === 'ar' && english}
          reveal={reveal}
        />
      ))}
      {locale === 'ar' && (
        <SwitchRow
          label="tracking.bankSms.englishLabels"
          value={english}
          onValueChange={setEnglish}
        />
      )}
    </View>
  );
}

function MessageInputSteps({ showEnglish }: { showEnglish: boolean }) {
  const { colors } = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const labels = [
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
            {locale === 'ar' ? ['١', '٢'][index] : String(index + 1)}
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
  number,
  expanded,
  onToggle,
  showEnglish,
  reveal
}: {
  section: Section;
  number: string;
  expanded: boolean;
  onToggle: () => void;
  showEnglish: boolean;
  reveal: Reveal;
}) {
  const { colors } = useTheme();
  const sectionRef = useRef<View>(null);
  const exampleRef = useRef<View>(null);
  const [exampleOpen, setExampleOpen] = useState(false);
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
                  <View ref={exampleRef} collapsable={false}>
                    <Pressable
                      accessibilityLabel={translate(
                        'tracking.bankSms.filterExample'
                      )}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: exampleOpen }}
                      onPress={() => {
                        setExampleOpen(!exampleOpen);
                        if (!exampleOpen) reveal(exampleRef);
                      }}
                      style={styles.example}
                    >
                      <StyledText
                        variant="subtitle"
                        style={[styles.grow, { color: colors.content.link }]}
                      >
                        tracking.bankSms.filterExample
                      </StyledText>
                      <View style={exampleOpen && styles.rotated}>
                        <DesignIcon
                          name="chevronDown"
                          size="sm"
                          decorative
                          color={colors.content.link}
                        />
                      </View>
                    </Pressable>
                    {exampleOpen && (
                      <View
                        style={[
                          styles.exampleText,
                          { backgroundColor: colors.surfaces.inset }
                        ]}
                      >
                        <StyledText>tracking.bankSms.filterHint</StyledText>
                        {showEnglish && (
                          <StyledText
                            variant="caption"
                            style={[
                              styles.english,
                              { color: colors.textSecondary }
                            ]}
                          >
                            {translate('tracking.bankSms.filterHint', 'en')}
                          </StyledText>
                        )}
                        <StyledText
                          variant="caption"
                          style={{ color: colors.textSecondary }}
                        >
                          tracking.bankSms.multiple
                        </StyledText>
                      </View>
                    )}
                  </View>
                )}
              </View>
            ))}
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
  example: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm
  },
  exampleText: {
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.control
  }
});
