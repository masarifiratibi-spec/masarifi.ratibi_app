import { useTheme } from '@/state/theme-context';
import React, { useState } from 'react';
import { View, StyleSheet, AppState, Platform } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { AssistantQuestionDisclosure, useQuestionAdmission } from './AssistantQuestionDisclosure';
import { AssistantLanding } from './AssistantLanding';
import { AssistantConversationView } from './AssistantConversationView';
import { AssistantActionPreviewScreen } from './AssistantActionPreviewScreen';
import { StyledText } from '@/components/StyledText';
import { FormField } from '@/design-system/components/forms/FormField';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import {
  GroupedList,
  NavigationRow
} from '@/design-system/components/navigation/GroupedList';
import { translateDynamic } from '@/localization/i18n';
import { buildAssistantSupportContext } from '@/features/support/support-context';
import type { AssistantResponse, AssistantUserTurn } from '@/domain/assistant';
import type { AssistantQuestionIntent } from '@/services/contracts/assistant-notifications-service';
import { AssistantQuestionRecovery } from './AssistantFunctionalStatus';
import { useAppShellStore } from '@/state/app-shell';
import {
  hasReadableSnapshot,
  isAuthoritativeReadDenial
} from '@/services/read-snapshot';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { StateView } from '@/design-system/components/feedback/StateView';
import * as queries from './assistant-queries';
import { assistantService } from '@/services/assistant-service';
import { assistantDraftService } from '@/services/assistant-draft-service';
import { budgetMonth, directText } from '@/services/live/assistant-direct-read';
import { usePreferenceStore } from '@/state/preferences';

type HomeProps = { initialConversationId?: string; initialQuestion?: string };
export function AssistantHomeScreen(props: HomeProps) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return <AssistantQuestionDisclosure><AssistantHomeContent key={ownerId ?? 'signed-out'} {...props} /></AssistantQuestionDisclosure>;
}

function AssistantHomeContent({
  initialConversationId,
  initialQuestion
}: HomeProps) {
  const { colors } = useTheme();
  const admitQuestion = useQuestionAdmission();
  const originatingOwner = useAppShellStore((state) => state.session?.userId ?? null);
  const insights = queries.useAssistantInsights();
  const createConversation = queries.useCreateAssistantConversation();
  const availability = queries.useAssistantAvailability?.();
  const operation = queries.useAssistantQuestionOperation?.();
  const resume = queries.useResumeAssistantQuestion?.();
  const retry = queries.useRetryAssistantQuestion?.();
  const unresolved = Boolean(
    operation?.data && !['completed', 'failed'].includes(operation.data.phase)
  );
  const [firstTurn, setFirstTurn] = useState<AssistantUserTurn | null>(null);
  const [submittedReportScope, setSubmittedReportScope] = useState<string>();
  const pendingReport = React.useRef<{
    operationId: string;
    scope: string;
    revision: string;
  } | null>(null);
  const acceptReport = React.useCallback((id?: string) => {
    const pending = pendingReport.current;
    if (!pending || pending.operationId !== id ||
        (useAppShellStore.getState().session?.userId ?? null) !== originatingOwner) return;
    pendingReport.current = null;
    setSubmittedReportScope(pending.scope);
    if (originatingOwner)
      void assistantDraftService.discard(originatingOwner, pending.scope, pending.revision)
        .catch(() => undefined);
  }, [originatingOwner]);
  const recoveryId = operation?.data?.operationId;
  React.useEffect(() => {
    if (operation?.data?.phase === 'completed') acceptReport(recoveryId);
  }, [operation?.data?.phase, recoveryId, acceptReport]);
  const firstDispatching = React.useRef(false);
  const [completedReply, setCompletedReply] = useState<ConversationProps['completedReply']>();
  const [facts, setFacts] = useState<string | null>(null);
  const activeRead = React.useRef<string | null>(null);
  const recent = React.useRef<Partial<Record<'budget_status' | 'recent_transactions', {
    period: string; zone: string; at: number; value: Promise<unknown>
  }>>>({});
  React.useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        recent.current = {};
        activeRead.current = null;
        setCompletedReply(undefined);
        setFacts(null);
      }
    });
    return () => { activeRead.current = null; listener.remove(); };
  }, []);

  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(initialConversationId ?? null);

  const canRead = availability?.data?.capabilities?.directRead === 'available' && !availability.isError;
  React.useEffect(() => {
    if (!canRead) {
      activeRead.current = null;
      setCompletedReply(undefined);
      setFacts(null);
    }
  }, [canRead]);
  const landing = !activeConversationId && !firstTurn && !unresolved;
  React.useEffect(() => {
    if (Platform.OS !== 'android' || !landing || !canRead || !originatingOwner || !assistantService.readFacts ||
        AppState.currentState !== 'active') {
      recent.current = {};
      return;
    }
    // Only on the landing screen. Keep a single short-lived, owner-scoped read in
    // memory per chip. No conversation, message or quota operation before a tap.
    const zone = usePreferenceStore.getState().timeZone;
    let period: string;
    try { period = budgetMonth(zone); } catch { return; }
    const at = Date.now();
    for (const intent of ['budget_status', 'recent_transactions'] as const) {
      const value = assistantService.readFacts(intent, originatingOwner, period).catch(() => null);
      recent.current[intent] = { period, zone, at, value };
    }
    const expiry = setTimeout(() => { recent.current = {}; }, 10000);
    return () => { clearTimeout(expiry); recent.current = {}; };
  }, [landing, canRead, originatingOwner]);

  const createError = createConversation.error as
    { code?: string } | null | undefined;
  const rejected = createError?.code === 'question_rejected' ||
    (retry?.error as { code?: string } | null)?.code === 'question_rejected';
  const creationFailed =
    createConversation.isError && createError?.code !== 'still_processing';

  const handleAskFirstQuestion = async (
    question: string,
    intent?: AssistantQuestionIntent,
    reportDraft?: { scope: string; revision: string }
  ): Promise<boolean> => {
    if (!admitQuestion()) return false;
    if (unresolved) {
      if (operation?.data?.conversationId)
        router.navigate(`/assistant/${operation.data.conversationId}`);
      else if (operation?.data?.question)
        setFirstTurn({
          id: operation.data.operationId,
          content: operation.data.question,
          status: 'unknown',
          createdAt: operation.data.createdAt ?? Date.now()
        });
      return false;
    }
    if (
      firstDispatching.current ||
      createConversation.isPending
    )
      return false;
    retry?.reset?.();
    resume?.reset?.();
    const operationId = `assistant-create-${Date.now()}`;
    if (reportDraft) pendingReport.current = { operationId, ...reportDraft };
    firstDispatching.current = true;
    setFacts(null);
    activeRead.current = operationId;
    if (originatingOwner && (intent === 'budget_status' || intent === 'recent_transactions') &&
        assistantService.readFacts && canRead) {
      const { locale, timeZone } = usePreferenceStore.getState();
      // The journal and canonical response still follow the regular send path.
      void (async () => {
        const period = budgetMonth(timeZone);
        const cached = recent.current[intent];
        const age = cached ? Date.now() - cached.at : Infinity;
        const warm = cached && cached.period === period && cached.zone === timeZone &&
          age >= 0 && age < 10000 ? await cached.value : null;
        if (activeRead.current !== operationId) return;
        const data = warm ?? await assistantService.readFacts!(intent, originatingOwner, period);
        if (activeRead.current !== operationId || AppState.currentState !== 'active' ||
            useAppShellStore.getState().session?.userId !== originatingOwner ||
            usePreferenceStore.getState().timeZone !== timeZone || period !== budgetMonth(timeZone)) return;
        setFacts(directText(intent, data, locale, timeZone, period));
      })().catch(() => undefined);
    }
    setFirstTurn({
      id: operationId,
      content: question,
      status: 'queued',
      createdAt: Date.now()
    });
    return new Promise<boolean>((resolve) => {
      createConversation.mutate(
        { question, intent, operationId, ownerId: originatingOwner },
        {
          onSuccess: (result: { value: { id: string }; completedReply?: ConversationProps['completedReply'] }) => {
            if (result.completedReply && activeRead.current === operationId && originatingOwner &&
                useAppShellStore.getState().session?.userId === originatingOwner &&
                AppState.currentState === 'active') {
              setCompletedReply(result.completedReply);
            }
            acceptReport(operationId);
            setActiveConversationId(result.value.id);
            resolve(true);
          },
          onError: (error) => {
            setFirstTurn((current) =>
              current
                ? {
                    ...current,
                    status:
                      (error as { code?: string })?.code === 'still_processing'
                        ? 'processing'
                        : 'unknown'
                  }
                : null
            );
            resolve(false);
          },
          onSettled: () => {
            firstDispatching.current = false;
          }
        }
      );
    });
  };

  const returnToLanding = React.useCallback(() => {
    activeRead.current = null;
    setFacts(null);
    setCompletedReply(undefined);
    setActiveConversationId(null);
    setFirstTurn(null);
  }, []);

  if (activeConversationId) {
    return (
      <AssistantConversationScreen
        conversationId={activeConversationId}
        initialUserTurn={firstTurn ?? undefined}
        completedReply={canRead ? completedReply : undefined}
        facts={canRead ? facts : null}
        onBack={returnToLanding}
      />
    );
  }

  if (firstTurn)
    return (
      <AssistantConversationView
        conversationId={firstTurn.id}
        responses={[]}
        facts={canRead && (!creationFailed || rejected) ? facts : null}
        userTurns={[
          {
            ...firstTurn,
            status:
              operation?.data?.operationId === firstTurn.id && operation.data.phase === 'failed'
                ? 'failed' : firstTurn.status
          }
        ]}
        onSendMessage={handleAskFirstQuestion}
        onBack={returnToLanding}
        availability={availability?.data ?? null}
        isSending={createConversation.isPending || unresolved || resume?.isPending || retry?.isPending}
        error={
          rejected ? translateDynamic(facts ? 'assistant.state.notSaved' : 'assistant.state.rejected') :
          creationFailed ? translateDynamic(createError?.code === 'traffic_busy' ? 'assistant.state.trafficBusy' : 'assistant.state.error') : undefined
        }
        functionalStatus={
          !rejected && unresolved && !createConversation.isPending ? (
            <AssistantQuestionRecovery
              operation={operation?.data}
              loading={resume?.isPending || retry?.isPending}
              error={creationFailed || resume?.isError || retry?.isError}
              onCheck={() =>
                resume?.mutate(originatingOwner, {
                  onSuccess: (result) => {
                    acceptReport(recoveryId);
                    setActiveConversationId(result.value.conversationId);
                  },
                  onSettled: () => operation?.refetch()
                })
              }
              onRetry={() =>
                admitQuestion() && retry?.mutate(originatingOwner, {
                  onSuccess: (result) => {
                    acceptReport(recoveryId);
                    setActiveConversationId(result.value.conversationId);
                  }
                })
              }
            />
          ) : undefined
        }
      />
    );

  let errorMessage: string | null = null;
  if (createError?.code === 'traffic_busy') {
    errorMessage = translateDynamic('assistant.state.trafficBusy');
  } else if (createError?.code === 'limit_reached') {
    errorMessage = translateDynamic('assistant.state.limit');
  } else if (createError?.code === 'offline') {
    errorMessage = translateDynamic('assistant.state.offline');
  } else if (
    createError ||
    insights.isError
  ) {
    errorMessage = translateDynamic('assistant.state.error');
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.surfaces.page }]}>
      {/* Header identification for screen reader */}
      <StyledText
        variant="title"
        accessible
        accessibilityLabel={translateDynamic('appShell.navigation.assistant')}
        style={styles.srOnly}
      >
        {translateDynamic('appShell.navigation.assistant')}
      </StyledText>

      {/* Main Landing Experience matching Reference 1 */}
      <AssistantLanding
        initialQuestion={initialQuestion}
        submittedReportScope={submittedReportScope}
        onAskQuestion={handleAskFirstQuestion}
        insight={insights.data?.[0]}
        onSelectConversation={(id) => {
          router.push(`/assistant/${id}`);
        }}
        loading={
          createConversation.isPending
        }
        error={errorMessage}
      />
    </View>
  );
}

type ConversationProps = {
  conversationId?: string;
  initialUserTurn?: AssistantUserTurn;
  completedReply?: Pick<AssistantResponse, 'id' | 'blocks'>;
  facts?: string | null;
  onBack?: () => void;
};
export function AssistantConversationScreen(props: ConversationProps) {
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  return (
    <AssistantQuestionDisclosure><AssistantConversationContent
      key={JSON.stringify([ownerId, props.conversationId])}
      {...props}
    /></AssistantQuestionDisclosure>
  );
}

function AssistantConversationContent({
  conversationId = 'conversation-1',
  initialUserTurn,
  completedReply,
  facts,
  onBack
}: ConversationProps) {
  const { colors } = useTheme();
  const admitQuestion = useQuestionAdmission();
  const originatingOwner = useAppShellStore((state) => state.session?.userId ?? null);
  const queryClient = useQueryClient();
  const [cursor, setCursor] = React.useState<string | undefined>(undefined);
  const latest = queries.useAssistantConversation(conversationId);
  const older = queries.useAssistantConversation(conversationId, cursor);
  const page = cursor ? older : latest;
  const availability = queries.useAssistantAvailability?.();
  const operation = queries.useAssistantQuestionOperation?.();
  const resume = queries.useResumeAssistantQuestion?.();
  const retry = queries.useRetryAssistantQuestion?.();
  const [renameTitle, setRenameTitle] = React.useState('');
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const [retainedResponses, setResponses] = React.useState<AssistantResponse[]>([]);
  const [retainedTurns, setUserTurns] = React.useState<AssistantUserTurn[]>([]);
  const [optimisticTurn, setOptimisticTurn] =
    React.useState<AssistantUserTurn | null>(null);
  const pendingAcknowledgement = React.useRef<{
    operationId: string;
    resolve: (accepted: boolean) => void;
  } | null>(null);
  const latestSubmission = React.useRef<{
    operationId: string;
    ownerId: string | null;
    conversationId: string;
  } | null>(null);
  const publicationScope = React.useRef({ cursor, accessDenied: false });
  const ask = queries.useAskAssistant((response, input) => {
    const submission = latestSubmission.current;
    if (
      !submission ||
      submission.operationId !== input.operationId ||
      submission.conversationId !== input.conversationId ||
      response.conversationId !== submission.conversationId ||
      (useAppShellStore.getState().session?.userId ?? null) !==
        submission.ownerId ||
      publicationScope.current.accessDenied
    )
      return;
    const deniedRead = [undefined, publicationScope.current.cursor].some(
      (readCursor) =>
        isAuthoritativeReadDenial(
          queryClient.getQueryState(
            queries.assistantKeys.conversation(
              submission.conversationId,
              readCursor,
              submission.ownerId
            )
          )?.error
        )
    );
    if (!deniedRead)
      setResponses((current) => mergeAssistantRows(current, [response]));
  });
  const resetAsk = ask.reset;
  const questionSendFailed =
    ask.isError &&
    (ask.error as { code?: string })?.code !== 'still_processing';
  const rename = queries.useRenameAssistantConversation();
  const remove = queries.useDeleteAssistantConversation();
  const feedback = queries.useAssistantFeedback();

  const latestData = hasReadableSnapshot(latest) ? latest.data : undefined;
  const data = hasReadableSnapshot(page) ? page.data : undefined;
  const accessDenied =
    isAuthoritativeReadDenial(latest.error) ||
    isAuthoritativeReadDenial(page.error);
  publicationScope.current = { cursor, accessDenied };
  const conversation = latestData?.conversation ?? data?.conversation;
  const nextCursor = data?.responses.nextCursor ?? null;
  // Keep the equality check for fresh but equivalent pages. Typing and send
  // status updates should not serialize the entire history again.
  const latestItems = latestData?.responses.items;
  const latestTurns = latestData?.userTurns;
  const olderItems = cursor ? data?.responses.items : undefined;
  const olderTurns = cursor ? data?.userTurns : undefined;
  const incomingPage = React.useMemo(() => {
    const responses = [...(latestItems ?? []), ...(olderItems ?? [])];
    const turns = [...(latestTurns ?? []), ...(olderTurns ?? [])];
    return { responses, turns, key: JSON.stringify([responses, turns]) };
  }, [latestItems, latestTurns, olderItems, olderTurns]);
  // Render the first authorized page immediately instead of first committing
  // an empty list and unmounting the direct answer for a frame.
  const responses = retainedResponses.length || accessDenied
    ? retainedResponses : incomingPage.responses;
  const userTurns = retainedTurns.length || accessDenied
    ? retainedTurns : incomingPage.turns;
  const pageKey = incomingPage.key;
  const pageItemsRef = React.useRef(incomingPage);
  pageItemsRef.current = incomingPage;

  React.useEffect(() => {
    setCursor(undefined);
    setResponses([]);
    setUserTurns([]);
    setOptimisticTurn(null);
    setRenameTitle('');
    setConfirmingDelete(false);
  }, [conversationId]);

  React.useEffect(() => {
    const incoming = pageItemsRef.current;
    setResponses((current) => mergeAssistantRows(current, incoming.responses));
    setUserTurns((current) => mergeAssistantRows(current, incoming.turns));
    setRenameTitle((current) => current || data?.conversation.title || '');
  }, [cursor, pageKey, data?.conversation.title]);

  React.useEffect(() => {
    if (accessDenied) {
      setResponses([]);
      setUserTurns([]);
    }
  }, [accessDenied]);

  const refreshHistory = latest.refetch;
  const refreshOperation = operation?.refetch;
  const refreshAvailability = availability?.refetch;
  React.useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshHistory?.();
        refreshOperation?.();
        refreshAvailability?.();
      }
    });
    return () => listener.remove();
  }, [refreshHistory, refreshOperation, refreshAvailability]);

  const answeredMessageIds = new Set(
    responses.flatMap((response) =>
      response.requestMessageId ? [response.requestMessageId] : []
    )
  );
  const questionOperation = operation?.data;
  const answered = Boolean(
    questionOperation?.conversationId === conversationId &&
    questionOperation.messageId && answeredMessageIds.has(questionOperation.messageId)
  );
  const unresolvedQuestion = Boolean(
    questionOperation && !answered && !['completed', 'failed'].includes(questionOperation.phase)
  );
  // Loading a conversation can settle the journal before its query cache updates.
  // Re-read the journal once for this reply. Never send the question again.
  const answeredOperation = answered && questionOperation?.phase === 'accepted'
    ? questionOperation.operationId : undefined;
  const rechecked = React.useRef<string | undefined>(undefined);
  const readOperation = operation?.refetch;
  React.useEffect(() => {
    if (!answeredOperation || !readOperation || rechecked.current === answeredOperation) return;
    rechecked.current = answeredOperation;
    void readOperation();
  }, [answeredOperation, readOperation]);
  const optimisticOperation =
    optimisticTurn && operation?.data?.operationId === optimisticTurn.id
      ? operation.data
      : null;
  const optimisticMessageId =
    optimisticOperation?.messageId ?? optimisticTurn?.id;
  const optimisticPersisted =
    userTurns.some((turn) => turn.id === optimisticMessageId) ||
    responses.some(
      (response) => response.requestMessageId === optimisticMessageId
    );
  const rejectedQuestion =
    (retry?.error as { code?: string } | null)?.code === 'question_rejected' ||
    (ask.error as { code?: string } | null)?.code === 'question_rejected';
  const needsRecovery = unresolvedQuestion && !ask.isPending && !rejectedQuestion &&
    (!questionOperation?.conversationId || questionOperation.conversationId === conversationId);
  const recoveryFailed = operation?.isError || resume?.isError || retry?.isError || questionSendFailed;
  const restoredTurn: AssistantUserTurn | null =
    operation?.data?.conversationId === conversationId &&
    operation.data.question &&
    !userTurns.some(
      (turn) =>
        turn.id === (operation.data?.messageId ?? operation.data?.operationId)
    ) &&
    !responses.some(
      (response) => response.requestMessageId === operation.data?.messageId
    )
      ? {
          id: operation.data.messageId ?? operation.data.operationId,
          content: operation.data.question,
          createdAt: operation.data.createdAt ?? 0,
          status:
            operation.data.phase === 'accepted'
              ? 'queued'
              : operation.data.phase === 'completed'
                ? 'completed'
                : operation.data.phase === 'failed'
                  ? 'failed'
                  : 'unknown'
        }
      : null;
  const waitingForInitialHistory = Boolean(
    initialUserTurn && !latest.data && !latest.isError
  );
  const initialTurns =
    initialUserTurn && !userTurns.length && !responses.length
      ? [initialUserTurn]
      : userTurns;

  React.useEffect(() => {
    const pending = pendingAcknowledgement.current;
    if (
      pending &&
      operation?.data?.conversationId === conversationId &&
      operation.data.operationId === pending.operationId &&
      ['completed', 'failed'].includes(operation.data.phase)
    ) {
      pendingAcknowledgement.current = null;
      pending.resolve(operation.data.phase === 'completed');
      if (operation.data.phase === 'completed') {
        setOptimisticTurn(null);
        resetAsk?.();
      }
    }
  }, [
    operation?.data?.operationId,
    operation?.data?.phase,
    operation?.data?.conversationId,
    optimisticTurn?.id,
    conversationId,
    resetAsk
  ]);

  React.useEffect(
    () => () => {
      latestSubmission.current = null;
      pendingAcknowledgement.current?.resolve(false);
      pendingAcknowledgement.current = null;
    },
    [conversationId]
  );

  const handleSendMessage = async (questionText: string): Promise<boolean> => {
    if (!admitQuestion()) return false;
    if (
      !questionText.trim() ||
      waitingForInitialHistory ||
      pendingAcknowledgement.current ||
      ask.isPending ||
      unresolvedQuestion
    )
      return false;
    resume?.reset?.();
    retry?.reset?.();
    const operationId = `ask-${Date.now()}`;
    const submittedOwner = originatingOwner;
    const submittedConversation = conversation?.id ?? conversationId;
    latestSubmission.current = {
      operationId,
      ownerId: submittedOwner,
      conversationId: submittedConversation
    };
    setOptimisticTurn({
      id: operationId,
      content: questionText,
      status: 'queued',
      createdAt: Date.now()
    });
    return new Promise<boolean>((resolve) => {
      pendingAcknowledgement.current = { operationId, resolve };
      ask.mutate(
        {
          conversationId: submittedConversation,
          ownerId: submittedOwner,
          question: questionText,
          operationId
        },
        {
          onSuccess: () => {
            if (pendingAcknowledgement.current?.operationId !== operationId)
              return;
            pendingAcknowledgement.current = null;
            setOptimisticTurn(null);
            resolve(true);
          },
          onError: (error) => {
            if (pendingAcknowledgement.current?.operationId !== operationId)
              return;
            const failure = error as {
              code?: string;
              definitiveRejection?: boolean;
              questionOperationId?: string;
            };
            const durableId = failure?.questionOperationId;
            setOptimisticTurn((current) =>
              current
                ? {
                    ...current,
                    id: durableId ?? current.id,
                    status:
                      failure?.code === 'still_processing'
                        ? 'processing'
                        : 'unknown'
                  }
                : null
            );
            if (durableId && !failure.definitiveRejection) {
              pendingAcknowledgement.current.operationId = durableId;
            } else {
              pendingAcknowledgement.current = null;
              resolve(false);
            }
          }
        }
      );
    });
  };

  const handleBack = React.useCallback(() => {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace('/assistant');
  }, [onBack]);

  const handleReviewAction = React.useCallback((previewId: string) => {
    router.push(`/assistant/${conversationId}/actions/${previewId}`);
  }, [conversationId]);

  const handleViewReport = React.useCallback(() => router.push('/reports'), []);
  const renderAction = React.useCallback((previewId: string, fallback: React.ReactNode) => (
    <AssistantActionPreviewScreen
      conversationId={conversationId ?? ''}
      previewId={previewId}
      inline
      fallback={fallback}
      onReviewAction={handleReviewAction}
    />
  ), [conversationId, handleReviewAction]);

  if (accessDenied)
    return (
      <StateView
        state="error"
        title={translateDynamic('assistant.state.error')}
      />
    );

  return (
    <View style={[styles.container, { backgroundColor: colors.surfaces.page }]}>
      {/* 1. Rich Modern Conversation View (Reference 2) */}
      {page.isError ? <FinancialRefreshStatus query={page} /> : null}
      <AssistantConversationView
        conversation={conversation}
        creationId={initialUserTurn?.id}
        conversationId={conversationId}
        responses={responses}
        completedReply={waitingForInitialHistory && !accessDenied && !responses.length ? completedReply : undefined}
        facts={waitingForInitialHistory && !responses.length ? facts : null}
        userTurns={
          optimisticTurn && !optimisticPersisted
            ? [
                ...userTurns,
                {
                  ...optimisticTurn,
                  id: optimisticMessageId ?? optimisticTurn.id,
                  status:
                    optimisticOperation?.phase === 'failed'
                      ? 'failed'
                      : optimisticTurn.status
                }
              ]
            : restoredTurn
              ? [...userTurns, restoredTurn]
              : initialTurns
        }
        onBack={handleBack}
        availability={availability?.data ?? null}
        functionalStatus={
          unresolvedQuestion && questionOperation?.conversationId &&
          questionOperation.conversationId !== conversationId ? (
            <ActionButton
              label="assistant.operation.open"
              variant="secondary"
              onPress={() => router.navigate(`/assistant/${questionOperation.conversationId}`)}
            />
          ) : needsRecovery ? (
            <AssistantQuestionRecovery
              operation={operation?.data}
              loading={resume?.isPending || retry?.isPending}
              error={recoveryFailed}
              onCheck={() => {
                resume?.mutate(originatingOwner, {
                  onSuccess: () => {
                    ask.reset?.();
                    setOptimisticTurn(null);
                  },
                  onSettled: () => {
                    operation?.refetch();
                    latest.refetch?.();
                  }
                });
              }}
              onRetry={() =>
                admitQuestion() && retry?.mutate(originatingOwner, {
                  onSuccess: () => {
                    ask.reset?.();
                    setOptimisticTurn(null);
                    latest.refetch?.();
                  }
                })
              }
            />
          ) : undefined
        }
        onSendMessage={handleSendMessage}
        onReviewAction={handleReviewAction}
        renderAction={renderAction}
        onViewReport={handleViewReport}
        isSending={
          waitingForInitialHistory ||
          ask.isPending ||
          Boolean(
            latest.data?.pendingMessageIds?.some(
              (id) => !answeredMessageIds.has(id)
            )
          ) ||
          unresolvedQuestion
        }
        error={
          rejectedQuestion ? translateDynamic('assistant.state.rejected') :
          (questionSendFailed && !answered) ||
          (!hasReadableSnapshot(page) && page.isError) ||
          feedback.isError ||
          data?.failureCode
            ? translateDynamic((ask.error as { code?: string } | null)?.code === 'traffic_busy' ? 'assistant.state.trafficBusy' : 'assistant.state.error')
            : null
        }
        onLoadOlder={() => nextCursor && setCursor(nextCursor)}
      />

      {/* 2. Management Controls & Forms Container */}
      <View style={styles.managementSection}>
        {conversation && (
          <StyledText variant="title" style={styles.srOnly}>
            {conversation.title}
          </StyledText>
        )}

        <View style={styles.srOnly}>
          <SurfaceCard style={styles.manageCard}>
            <FormField
              label={translateDynamic('assistant.input.rename')}
              value={renameTitle}
              onChangeText={setRenameTitle}
            />
            <ActionButton
              label="assistant.action.rename"
              loading={Boolean(rename?.isPending)}
              onPress={() =>
                conversation &&
                renameTitle.trim() &&
                rename.mutate({
                  id: conversation.id,
                  title: renameTitle.trim(),
                  expectedVersion: conversation.version,
                  operationId: `rename-${Date.now()}`
                })
              }
            />
            <ActionButton
              label="assistant.action.delete"
              variant="destructive"
              onPress={() => setConfirmingDelete(true)}
            />
            {confirmingDelete ? (
              <>
                <ActionButton
                  label="assistant.action.cancelDelete"
                  variant="secondary"
                  onPress={() => setConfirmingDelete(false)}
                />
                <ActionButton
                  label="assistant.action.confirmDelete"
                  variant="destructive"
                  loading={Boolean(remove?.isPending)}
                  onPress={() =>
                    conversation &&
                    remove.mutate({
                      id: conversation.id,
                      expectedVersion: conversation.version,
                      operationId: `delete-${Date.now()}`
                    })
                  }
                />
              </>
            ) : null}
          </SurfaceCard>

          {responses[0] ? (
            <GroupedList label={translateDynamic('assistant.feedback.report')}>
              <NavigationRow
                label={translateDynamic('assistant.feedback.report')}
                onPress={() =>
                  feedback.mutate({
                    responseId: responses[0].id,
                    feedback: 'reported',
                    operationId: `report-${Date.now()}`
                  })
                }
              />
              <NavigationRow
                label={translateDynamic('support.report.assistant')}
                onPress={() =>
                  router.push({
                    pathname: '/support/new',
                    params: {
                      mode: 'assistant_report',
                      context: JSON.stringify(
                        buildAssistantSupportContext(responses[0], {
                          appVersion: '1.0.0'
                        })
                      )
                    }
                  })
                }
              />
            </GroupedList>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export function mergeAssistantRows<T extends { id: string; createdAt: number }>(
  current: readonly T[],
  incoming: readonly T[]
): T[] {
  return [
    ...new Map([...current, ...incoming].map((row) => [row.id, row])).values()
  ].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

const styles = StyleSheet.create({
  container: {
    flex: 1
  },
  managementSection: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 0,
    overflow: 'hidden',
    opacity: 0
  },
  manageCard: {
    gap: 8,
    padding: 8
  },
  srOnly: {
    height: 0,
    opacity: 0,
    overflow: 'hidden',
    width: 0
  }
});
