import React, { useRef, useEffect, useMemo } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
  AppState
} from 'react-native';
import { getCalendars } from 'expo-localization';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { AssistantHeaderBanner } from './components/AssistantHeaderBanner';
import { UserMessageBubble } from './components/UserMessageBubble';
import { AssistantMessageBubble } from './components/AssistantMessageBubble';
import { AssistantTypingIndicator } from './components/AssistantTypingIndicator';
import { AssistantFollowUpSuggestions } from './components/AssistantFollowUpSuggestions';
import {
  AssistantComposer,
  type AssistantComposerProps
} from './components/AssistantComposer';
import { StyledText } from '@/components/StyledText';
import { spacing } from '@/design-system/tokens';
import type {
  AssistantConversation,
  AssistantResponse,
  AssistantUserTurn
} from '@/domain/assistant';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import type { AssistantAvailability } from './AssistantFunctionalStatus';

export interface AssistantConversationViewProps {
  conversation?: AssistantConversation | null;
  conversationId: string;
  creationId?: string;
  responses: readonly AssistantResponse[];
  onSendMessage: AssistantComposerProps['onSendMessage'];
  onReviewAction?: (previewId: string) => void;
  renderAction?: (
    previewId: string,
    fallback: React.ReactNode
  ) => React.ReactNode;
  onViewReport?: () => void;
  userTurns?: readonly AssistantUserTurn[];
  onBack?: () => void;
  completedReply?: Pick<AssistantResponse, 'id' | 'blocks'>;
  facts?: string | null;
  functionalStatus?: React.ReactNode;
  availability?: AssistantAvailability | null;
  isSending?: boolean;
  error?: string | null;
  onLoadOlder?: () => void;
  testID?: string;
}

const Banner = React.memo(AssistantHeaderBanner);
const Answer = React.memo(AssistantMessageBubble);
const Question = React.memo(UserMessageBubble);
const EMPTY_USER_TURNS: readonly AssistantUserTurn[] = [];

export function AssistantConversationView({
  conversation: _conversation,
  conversationId,
  creationId,
  responses,
  onSendMessage,
  onReviewAction,
  renderAction,
  onViewReport,
  userTurns = EMPTY_USER_TURNS,
  onBack,
  completedReply,
  facts,
  functionalStatus,
  availability,
  isSending = false,
  error,
  onLoadOlder,
  testID = 'assistant-conversation-view'
}: AssistantConversationViewProps) {
  const { colors } = useTheme();
  const insets = React.useContext(SafeAreaInsetsContext);
  const [uses24HourClock, setUses24HourClock] = React.useState(
    () => getCalendars()[0]?.uses24hourClock
  );
  const hour12 = uses24HourClock == null ? undefined : !uses24HourClock;
  const locale = usePreferenceStore((state) => state.locale);
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
        hour12
      }),
    [locale, hour12]
  );
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setUses24HourClock(getCalendars()[0]?.uses24hourClock);
      }
    });
    return () => subscription.remove();
  }, []);
  const [keyboardVisible, setKeyboardVisible] = React.useState(() =>
    Keyboard.isVisible()
  );
  useEffect(() => {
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
  const flatListRef = useRef<FlatList>(null);
  const orderedTurns = useMemo(() => {
    const turns = new Map<
      string,
      AssistantUserTurn & { response?: AssistantResponse }
    >();
    userTurns.forEach((turn) => turns.set(turn.id, turn));
    responses.forEach((response) => {
      const id = response.requestMessageId ?? response.id;
      turns.set(id, {
        ...(turns.get(id) ?? {
          id,
          content: response.question,
          createdAt: response.requestCreatedAt ?? response.createdAt,
          status: 'completed'
        }),
        response
      });
    });
    return [...turns.values()].sort(
      (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)
    );
  }, [userTurns, responses]);
  // Keep the device time zone consistent with the per-message clock.
  const dayLabels = useMemo(() => {
    const labels = new Map<string, string>();
    if (orderedTurns.length < 2) return labels;
    const formatter = new Intl.DateTimeFormat(locale, {
      day: 'numeric', month: 'long', year: 'numeric'
    });
    let previous = '';
    for (const turn of orderedTurns) {
      if (!(turn.createdAt > 0)) continue;
      const day = formatter.format(turn.createdAt);
      if (day !== previous) labels.set(turn.id, day);
      previous = day;
    }
    if (labels.size < 2) labels.clear();
    return labels;
  }, [locale, orderedTurns]);
  const waitingForAnswer =
    isSending ||
    orderedTurns.some(
      (turn) => !turn.response && ['queued', 'processing'].includes(turn.status)
    );
  // A restored question can block sending while it needs a status check.
  const awaitingCheck = functionalStatus && orderedTurns.at(-1)?.status === 'unknown';
  const handleBack = React.useCallback(() => {
    if (Keyboard.isVisible()) Keyboard.dismiss();
    else onBack?.();
  }, [onBack]);
  useEffect(() => {
    if (!onBack) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      handleBack();
      return true;
    });
    return () => listener.remove();
  }, [handleBack, onBack]);

  // New content or a resized keyboard should follow the tail only while
  // reading it. Prepending history keeps the visible message anchored.
  const followTail = useRef(true);
  const readingHistory = useRef(false);
  React.useLayoutEffect(() => {
    followTail.current = true;
    readingHistory.current = false;
  }, [conversationId]);
  const alignTail = () => {
    if (followTail.current && orderedTurns.length)
      flatListRef.current?.scrollToEnd({ animated: false });
  };
  const send = (message: string) => {
    followTail.current = true;
    readingHistory.current = false;
    return onSendMessage(message);
  };

  const factsTurn = facts || completedReply ? orderedTurns[0]?.id : undefined;
  // Merge responses into a flat sequence of user questions and AI answers
  const renderItem = React.useCallback(({
    item
  }: {
    item: AssistantUserTurn & { response?: AssistantResponse };
  }) => (
    <View style={styles.turnGroup}>
      {dayLabels.has(item.id) && (
        <StyledText accessibilityRole="header" style={[styles.dayLabel, { color: colors.content.secondary }]}>
          {dayLabels.get(item.id)}
        </StyledText>
      )}
      {/* 1. User Question */}
      {item.content && (
        <Question
          message={item.content}
          status={item.response || (completedReply && item.id === factsTurn) ? 'completed' : item.status}
          timestamp={
            item.createdAt > 0 ? clock.format(item.createdAt) : undefined
          }
        />
      )}

      {/* 2. AI Response Bubble */}
      {item.response ? (
        <Answer
          response={item.response}
          conversationId={conversationId}
          onReviewAction={onReviewAction}
          renderAction={renderAction}
          onViewReport={onViewReport}
          timestamp={clock.format(item.response.createdAt)}
        />
      ) : completedReply && item.id === factsTurn ? (
        <Answer response={completedReply} />
      ) : facts && item.id === factsTurn ? (
        <View testID="assistant-direct-facts" style={[styles.directCard, {backgroundColor: colors.surfaces.card}]}>
          <StyledText accessibilityLiveRegion="polite" style={{color: colors.content.primary}}>{facts}</StyledText>
        </View>
      ) : null}
    </View>
  ), [clock, completedReply, facts, factsTurn, colors.content.primary, colors.surfaces.card, colors.content.secondary, conversationId, dayLabels, onReviewAction, onViewReport, renderAction]);

  return (
    <KeyboardAvoidingView
      testID={testID}
      style={[styles.root, { backgroundColor: colors.surfaces.page }]}
      behavior="padding"
      enabled={keyboardVisible}
      // FoundationProviders already places this screen below the top safe area.
      keyboardVerticalOffset={insets?.top ?? 0}
    >
      {/* 1. Top Sub-Header Identity Banner */}
      <Banner availability={availability} onBack={onBack ? handleBack : undefined} />

      {/* 2. Chat Conversation List */}
      <FlatList
        ref={flatListRef}
        testID="assistant-message-list"
        data={orderedTurns}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={alignTail}
        onLayout={alignTail}
        onScrollBeginDrag={({ nativeEvent }) => {
          readingHistory.current = true;
          if (nativeEvent.contentOffset.y <= 0) onLoadOlder?.();
        }}
        onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
          if (!readingHistory.current) return;
          const distance = contentSize.height - layoutMeasurement.height - contentOffset.y;
          followTail.current = distance <= 64;
        }}
        scrollEventThrottle={64}
        onStartReached={() => {
          if (readingHistory.current) onLoadOlder?.();
        }}
        onStartReachedThreshold={0.15}
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        ListFooterComponent={
          (waitingForAnswer && !completedReply) || error || functionalStatus ? (
            <View
              testID="assistant-thinking-indicator"
              style={styles.thinkingContainer}
            >
              {waitingForAnswer && !completedReply && !facts && !error && !awaitingCheck ? <AssistantTypingIndicator /> : null}
              {functionalStatus}
              {error && !functionalStatus ? (
                <StyledText
                  style={[styles.thinkingText, { color: colors.content.link }]}
                >
                  {error}
                </StyledText>
              ) : null}
            </View>
          ) : null
        }
      />

      {/* 3. Follow-up suggestions */}
      {!keyboardVisible && !waitingForAnswer &&
        responses.length > 0 &&
        !responses.at(-1)?.proposedActionIds?.length && (
          <AssistantFollowUpSuggestions
            onSelectSuggestion={send}
            disabled={isSending}
          />
        )}

      {/* 4. Bottom Sticky Composer */}
      <AssistantComposer
        creationId={creationId}
        conversationId={conversationId}
        onSendMessage={send}
        loading={waitingForAnswer}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1
  },
  listContent: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
    paddingTop: spacing.sm
  },
  dayLabel: { textAlign: 'center', fontSize: 14, lineHeight: 22, marginVertical: spacing.sm },
  turnGroup: {
    gap: spacing.xs,
    width: '100%'
  },
  directCard: { marginHorizontal: spacing.md, padding: spacing.md, borderRadius: 18 },
  thinkingContainer: {
    alignItems: 'stretch',
    gap: spacing.xs,
    marginVertical: spacing.xs
  },
  thinkingText: {
    fontSize: 13,
    fontWeight: '600'
  }
});
