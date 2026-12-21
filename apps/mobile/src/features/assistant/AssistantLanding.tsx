import React from 'react';
import { useTheme } from '@/state/theme-context';
import {
  ScrollView,
  View,
  StyleSheet,
  Keyboard,
  KeyboardAvoidingView,
  Platform
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { AssistantLandingHeader } from './components/AssistantLandingHeader';
import { AssistantHero } from './components/AssistantHero';
import { AssistantAskCard } from './components/AssistantAskCard';
import { AssistantSuggestedQuestions } from './components/AssistantSuggestedQuestions';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { type ThemeColors, radius, spacing } from '@/design-system/tokens';
import type { AssistantQuestionIntent } from '@/services/contracts/assistant-notifications-service';
import type { AssistantFinancialInsight } from '@/services/contracts/assistant-notifications-service';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { usePreferenceStore } from '@/state/preferences';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { useDraftNavigationGuard } from '@/features/shell/useDraftNavigationGuard';
import { useAssistantDraft } from './useAssistantDraft';
import { AssistantDraftStatus } from './AssistantDraftStatus';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

const Header = React.memo(AssistantLandingHeader);
const Hero = React.memo(AssistantHero);
const Suggestions = React.memo(AssistantSuggestedQuestions);

export interface AssistantLandingProps {
  initialQuestion?: string;
  submittedReportScope?: string;
  onAskQuestion: (
    question: string,
    intent?: AssistantQuestionIntent,
    reportDraft?: { scope: string; revision: string }
  ) => void | Promise<boolean>;
  insight?: AssistantFinancialInsight;
  conversations?: readonly { id: string; title: string }[];
  onSelectConversation?: (id: string) => void;
  loading?: boolean;
  error?: string | null;
  onBack?: () => void;
}

export function AssistantLanding({
  initialQuestion,
  submittedReportScope,
  onAskQuestion,
  insight,
  loading = false,
  error = null,
  onBack,
  onSelectConversation
}: AssistantLandingProps) {
  const { colors } = useTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const insets = React.useContext(SafeAreaInsetsContext);
  const [keyboardVisible, setKeyboardVisible] = React.useState(
    () => Keyboard.isVisible?.() ?? false
  );
  React.useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true)
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardVisible(false)
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const scope = React.useMemo(
    () => initialQuestion
      ? `report:${bytesToHex(sha256(utf8ToBytes(initialQuestion)))}`
      : 'landing',
    [initialQuestion]
  );
  // Keep the same storage scope so any newer saved revision still wins.
  const draft = useAssistantDraft(scope, scope === submittedReportScope ? '' : initialQuestion);
  const hasUnsentQuestion = Boolean(draft.text.trim());
  const handleBack = () => {
    if (onBack) {
      onBack();
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/home');
    }
  };

  const { requestClose } = useDraftNavigationGuard({
    dirty: hasUnsentQuestion,
    discard: () => draft.discard(),
    close: handleBack,
    copy: {
      title: translate('assistant.unsent.title'),
      message: translate('assistant.unsent.message'),
      keep: translate('assistant.unsent.keep'),
      discard: translate('assistant.unsent.discard')
    }
  });

  const handleAskQuestion = async (
    question: string,
    intent?: AssistantQuestionIntent
  ) => {
    const revision = question === draft.text.trim() ? draft.revision : null;
    if (initialQuestion && revision) {
      // The owner screen can also confirm this operation after recovery.
      await onAskQuestion(question, intent, { scope, revision });
      return;
    }
    const accepted =
      intent === undefined
        ? await onAskQuestion(question)
        : await onAskQuestion(question, intent);
    if (accepted === true && revision) await draft.discard(revision);
  };

  // Keep static artwork and shortcuts independent of each keystroke.
  // Always invoke the latest guard and revision-aware submission.
  const handlers = React.useRef({ requestClose, handleAskQuestion });
  React.useLayoutEffect(() => {
    handlers.current = { requestClose, handleAskQuestion };
  });
  const close = React.useCallback(() => handlers.current.requestClose(), []);
  const selectQuestion = React.useCallback(
    (question: string, intent: AssistantQuestionIntent) => {
      void handlers.current.handleAskQuestion(question, intent).catch(() => undefined);
    },
    []
  );
  const selectConversation = React.useCallback((id: string) => {
    if (onSelectConversation) onSelectConversation(id);
    else router.push(`/assistant/${id}`);
  }, [onSelectConversation]);

  const busy = loading || draft.loading;
  const content = React.useMemo(() => (
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          keyboardVisible && styles.typingContent
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {!keyboardVisible ? (
          <View style={styles.heroZone}>
            <Hero />
            {insight ? (
              <BudgetSummary insight={insight} />
            ) : null}
          </View>
        ) : null}

        <View style={styles.bottomZone}>
          {error ? (
            <View style={styles.errorContainer}>
              <StyledText accessibilityRole="alert" style={styles.errorText}>
                {error}
              </StyledText>
            </View>
          ) : null}
          {!keyboardVisible ? (
            <Suggestions
              onSelectQuestion={selectQuestion}
              disabled={busy}
            />
          ) : null}
        </View>
      </ScrollView>
  ), [busy, error, insight, keyboardVisible, selectQuestion, styles]);

  return (
    <KeyboardAvoidingView
      testID="assistant-landing"
      style={styles.root}
      behavior="padding"
      enabled={keyboardVisible}
      keyboardVerticalOffset={insets?.top ?? 0}
    >
      <Header onBack={close} onSelectConversation={selectConversation} />

      {content}
      <View style={styles.dock}>
        <AssistantDraftStatus draft={draft} />
        <AssistantAskCard
          text={draft.text}
          onChangeText={draft.change}
          onAskQuestion={(question) => {
            void handleAskQuestion(question).catch(() => undefined);
          }}
          loading={loading || draft.loading}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

// Typing does not change the budget or its formatted amount.
const BudgetSummary = React.memo(function BudgetSummary({
  insight
}: { insight: AssistantFinancialInsight }) {
  const { colors } = useTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const amount = formatMinorAmount(insight.spentMinor, insight.currency, locale);
  return (
    <SurfaceCard testID="assistant-proactive-insight" style={styles.insightCard}>
      <StyledText variant="caption" style={styles.insightTitle}>
        assistant.insight.title
      </StyledText>
      <View style={[styles.summaryLine, { direction }]}>
        <StyledText variant="subtitle" style={styles.name}>{insight.budgetName}</StyledText>
        <StyledText variant="title" style={styles.amount}>{amount.replace('\u00a0', ' ')}</StyledText>
      </View>
    </SurfaceCard>
  );
});

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      backgroundColor: colors.surfaces.page,
      flex: 1
    },
    scrollContent: {
      flexGrow: 1,
      gap: spacing.lg,
      paddingHorizontal: 20,
      paddingBottom: spacing.sm,
      paddingTop: spacing.sm
    },
    typingContent: { justifyContent: 'flex-end', paddingBottom: spacing.sm },
    heroZone: {
      flex: 1,
      minHeight: 192,
      justifyContent: 'center',
      gap: spacing.lg,
      width: '100%'
    },
    dock: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.md },
    bottomZone: {
      gap: spacing.sm,
      width: '100%'
    },
    errorContainer: {
      backgroundColor: colors.iconBadges.danger.background,
      borderColor: colors.iconBadges.danger.border,
      borderRadius: radius.control,
      borderWidth: 1,
      padding: spacing.md
    },
    errorText: {
      color: colors.iconBadges.danger.foreground,
      fontSize: 13,
      textAlign: 'center'
    },
    insightTitle: { color: colors.content.secondary },
    summaryLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing.sm
    },
    name: { flexShrink: 1 },
    amount: { color: colors.content.link, fontVariant: ['tabular-nums'] },
    insightCard: {
      gap: spacing.xs,
      padding: spacing.md
    }
  });
