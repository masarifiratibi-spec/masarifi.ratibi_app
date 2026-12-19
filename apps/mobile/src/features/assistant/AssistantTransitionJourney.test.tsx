import {
  AssistantHomeScreen,
  AssistantConversationScreen
} from './AssistantHomeScreen';
import React from 'react';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within
} from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { router } from 'expo-router';
import { BackHandler, Keyboard, Platform } from 'react-native';

const mockAssistantQueries = jest.requireMock<Record<string, jest.Mock>>(
  './assistant-queries'
);

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    navigate: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(),
    replace: jest.fn()
  },
  useLocalSearchParams: () => ({ conversationId: 'conv-101' })
}));
jest.mock('./assistant-queries', () => ({
  useAssistantConsent: jest.fn(),
  useAssistantInsights: jest.fn(),
  useSetAssistantConsent: jest.fn(),
  useCreateAssistantConversation: jest.fn(),
  useAssistantConversations: jest.fn(),
  useAssistantConversation: jest.fn(),
  useAskAssistant: jest.fn(),
  useRenameAssistantConversation: jest.fn(),
  useDeleteAssistantConversation: jest.fn(),
  useAssistantFeedback: jest.fn(),
  useAssistantAvailability: jest.fn(),
  useAssistantQuestionOperation: jest.fn(),
  useResumeAssistantQuestion: jest.fn(),
  useRetryAssistantQuestion: jest.fn()
}));

describe('Assistant Transition & Chat Journey', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAssistantQueries.useAssistantAvailability.mockReturnValue({
      data: undefined
    });
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      data: null
    });
    mockAssistantQueries.useResumeAssistantQuestion.mockReturnValue({
      isError: false
    });
    mockAssistantQueries.useRetryAssistantQuestion.mockReturnValue({
      isError: false
    });
    changeLocale('ar');
    mockAssistantQueries.useAssistantInsights.mockReturnValue({ data: [] });
    usePreferenceStore.setState({ hideBalances: false });

    mockAssistantQueries.useAssistantConsent.mockReturnValue({
      data: {
        status: 'enabled',
        disclosedDataCategories: ['transactions', 'planning', 'reports'],
        consentedAt: 1000,
        disabledAt: null,
        version: 1
      },
      isLoading: false,
      isError: false
    });
    mockAssistantQueries.useSetAssistantConsent.mockReturnValue({
      mutate: jest.fn()
    });
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
      mutate: jest.fn(),
      error: null
    });
    mockAssistantQueries.useAssistantConversations.mockReturnValue({
      data: { items: [], nextCursor: null, total: 0 },
      isLoading: false,
      isError: false
    });
    mockAssistantQueries.useAssistantConversation.mockReturnValue({
      data: {
        conversation: {
          id: 'conv-101',
          title: 'استفسار مالي',
          status: 'active',
          createdAt: 1,
          updatedAt: 2,
          lastResponseId: 'resp-101',
          version: 1
        },
        responses: {
          items: [
            {
              id: 'resp-101',
              conversationId: 'conv-101',
              question: 'كم صرفت هالشهر؟',
              responseType: 'direct',
              blocks: [
                { label: 'fact', key: 'assistant.answer.direct', values: {} }
              ],
              period: 'monthly:2026-05-01',
              dataAsOf: 1,
              snapshot: {
                sources: [{ kind: 'report', id: 'report-1', version: 1 }],
                values: [
                  {
                    key: 'assistant.context.report.expense',
                    minor: 425000,
                    currency: 'SAR',
                    status: 'available'
                  }
                ],
                completeness: {
                  confirmed: 1,
                  reviewRequired: 0,
                  conflicts: 0,
                  reasons: []
                },
                reportReference: 'report-1'
              },
              limitations: [],
              proposedActionIds: [],
              feedback: null,
              createdAt: 1
            }
          ],
          nextCursor: null,
          total: 1
        }
      },
      isLoading: false,
      isError: false
    });
    mockAssistantQueries.useAskAssistant.mockReturnValue({
      mutate: jest.fn(),
      isPending: false
    });
    mockAssistantQueries.useRenameAssistantConversation.mockReturnValue({
      mutate: jest.fn(),
      isPending: false
    });
    mockAssistantQueries.useDeleteAssistantConversation.mockReturnValue({
      mutate: jest.fn(),
      isPending: false
    });
    mockAssistantQueries.useAssistantFeedback.mockReturnValue({
      mutate: jest.fn(),
      isPending: false,
      isError: false
    });
  });

  it('transitions from landing to active chat when first question is asked', () => {
    let successCallback: ((res: { value: { id: string } }) => void) | undefined;
    const createConversationMock = jest.fn((_payload, options) => {
      successCallback = options?.onSuccess;
    });
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
      mutate: createConversationMock,
      error: null
    });

    renderWithProviders(<AssistantHomeScreen />);

    // Initially in Landing State (Reference 1)
    expect(screen.getByTestId('assistant-hero')).toBeTruthy();
    expect(screen.getByTestId('assistant-ask-card')).toBeTruthy();

    // User types question and submits
    fireEvent.changeText(
      screen.getByTestId('assistant-ask-input'),
      'كم صرفت هالشهر؟'
    );
    fireEvent.press(screen.getByTestId('assistant-ask-submit-button'));

    expect(createConversationMock).toHaveBeenCalledWith(
      expect.objectContaining({ question: 'كم صرفت هالشهر؟' }),
      expect.anything()
    );

    // Simulate mutation success and verify seamless in-place transition
    act(() => {
      successCallback?.({ value: { id: 'conv-101' } });
    });

    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByTestId('assistant-conversation-view')).toBeTruthy();
    expect(screen.queryByTestId('assistant-ask-card')).toBeNull();
  });

  it('opens the recovered conversation after a successful status check without another send', async () => {
    const create = jest.fn();
    const check = jest.fn((_owner, options) => {
      options.onSuccess({ value: { conversationId: 'conv-101' } });
    });
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({ mutate: create });
    mockAssistantQueries.useResumeAssistantQuestion.mockReturnValue({ mutate: check });
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      data: { phase: 'prepared', operationId: 'existing-operation', question: 'Previous question' }
    });
    renderWithProviders(<AssistantHomeScreen />);
    fireEvent.press(screen.getByTestId('suggestion-card-budget'));
    fireEvent.press(screen.getByText('التحقق من حالة السؤال'));
    expect(check).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('assistant-message-bubble')).toBeTruthy());
  });

  it('DEF-019 keeps the quick question visible through loading and returns Back to the landing', async () => {
    let accepted: ((result: { value: { id: string } }) => void) | undefined;
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
      mutate: (_payload: unknown, options: { onSuccess: typeof accepted }) => {
        accepted = options.onSuccess;
      },
      error: null
    });
    const loadedConversation = mockAssistantQueries.useAssistantConversation();
    mockAssistantQueries.useAssistantConversation.mockReturnValue({
      data: undefined,
      isPending: true,
      isLoading: true
    });
    let refresh!: () => void;
    let back: (() => boolean | null | undefined) | undefined;
    const listener = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_event, callback) => {
        back = callback;
        return { remove: jest.fn() };
      });
    const keyboard = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
    function RefreshableHome() {
      const [, setVersion] = React.useState(0);
      refresh = () => setVersion((version) => version + 1);
      return <AssistantHomeScreen />;
    }
    renderWithProviders(<RefreshableHome />);
    fireEvent.press(screen.getByTestId('suggestion-card-spending'));
    expect(
      within(screen.getByTestId('user-message-bubble')).getByText(
        'كم صرفت هالشهر؟'
      )
    ).toBeTruthy();
    await act(async () => {
      accepted?.({ value: { id: 'conv-101' } });
    });
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.queryByTestId('assistant-landing')).toBeNull();
    expect(screen.getByText('كم صرفت هالشهر؟')).toBeTruthy();
    expect(screen.getByTestId('assistant-composer-input')).toHaveProp(
      'editable',
      true
    );
    expect(screen.getByTestId('assistant-composer-send-button')).toBeDisabled();
    mockAssistantQueries.useAssistantConversation.mockReturnValue(
      loadedConversation
    );
    await act(async () => {
      refresh();
    });
    await waitFor(() => {
      expect(screen.getAllByTestId('user-message-bubble')).toHaveLength(1);
    });
    expect(
      within(screen.getByTestId('user-message-bubble')).getByText(
        'كم صرفت هالشهر؟'
      )
    ).toBeTruthy();
    expect(screen.getByTestId('assistant-composer-input')).toHaveProp(
      'editable',
      true
    );
    act(() => {
      expect(back?.()).toBe(true);
    });
    expect(screen.getByTestId('assistant-hero')).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
    listener.mockRestore();
    keyboard.mockRestore();
  });

  it('shows both sides immediately when balances elsewhere are hidden', () => {
    const conversation = mockAssistantQueries.useAssistantConversation().data;
    const response = conversation.responses.items[0];
    response.blocks = [
      {
        label: 'fact',
        key: 'مصروفاتك المؤكدة هالشهر 4,250 ريال.',
        values: {}
      }
    ];
    usePreferenceStore.setState({ hideBalances: true });

    renderWithProviders(
      <AssistantHomeScreen initialConversationId="conv-101" />
    );

    const answer = within(screen.getByTestId('assistant-message-bubble'));
    expect(screen.queryByText('••••')).toBeNull();
    expect(screen.queryByText('عرض سؤالي')).toBeNull();
    expect(screen.queryByText('عرض هذا الرد')).toBeNull();
    expect(within(screen.getByTestId('user-message-bubble')).getByText(response.question)).toBeTruthy();
    expect(answer.getByText(/مصروفاتك المؤكدة هالشهر 4,250 ريال/)).toBeTruthy();
    expect(usePreferenceStore.getState().hideBalances).toBe(true);
  });

  it.each(['success', 'error'] as const)(
    'clears the composer only after a confirmed send %s',
    async (outcome) => {
      let callbacks:
        { onSuccess?: () => void; onError?: () => void } | undefined;
      mockAssistantQueries.useAskAssistant.mockReturnValue({
        mutate: (_input: unknown, options: typeof callbacks) => {
          callbacks = options;
        },
        isPending: false
      });
      renderWithProviders(
        <AssistantConversationScreen conversationId="conv-101" />
      );
      fireEvent.changeText(
        screen.getByTestId('assistant-composer-input'),
        'إيه آخر معاملة؟'
      );
      fireEvent.press(screen.getByTestId('assistant-composer-send-button'));
      expect(screen.getByTestId('assistant-composer-input')).toHaveProp(
        'value',
        'إيه آخر معاملة؟'
      );
      await act(async () => {
        if (outcome === 'success') callbacks?.onSuccess?.();
        else callbacks?.onError?.();
      });
      expect(screen.getByTestId('assistant-composer-input')).toHaveProp(
        'value',
        outcome === 'success' ? '' : 'إيه آخر معاملة؟'
      );
    }
  );

  it.each([false, true])(
    'acknowledges a timed-out original only after its journal completes, preserving an edited draft=%s',
    async (edited) => {
      let input: { operationId: string; question: string } | undefined;
      const submitted: string[] = [];
      let callbacks:
        | {
            onError?: (error: {
              code: string;
              questionOperationId?: string;
            }) => void;
          }
        | undefined;
      let operation: unknown = null;
      let refresh!: () => void;
      const reset = jest.fn();
      mockAssistantQueries.useAskAssistant.mockReturnValue({
        mutate: (value: typeof input, options: typeof callbacks) => {
          input = value;
          submitted.push(value!.question);
          callbacks = options;
        },
        isPending: false,
        isError: true,
        error: { code: 'still_processing' },
        reset
      });
      mockAssistantQueries.useAssistantQuestionOperation.mockImplementation(
        () => ({ data: operation })
      );
      function RefreshableChat() {
        const [, setVersion] = React.useState(0);
        refresh = () => setVersion((value) => value + 1);
        return <AssistantConversationScreen conversationId="conv-101" />;
      }
      renderWithProviders(<RefreshableChat />);
      fireEvent.changeText(
        screen.getByTestId('assistant-composer-input'),
        'إيه آخر معاملة؟'
      );
      fireEvent.press(screen.getByTestId('assistant-composer-send-button'));
      await act(async () => {
        callbacks?.onError?.({
          code: 'still_processing',
          questionOperationId: input?.operationId
        });
      });
      expect(screen.getByRole('progressbar')).toBeOnTheScreen();
      fireEvent.press(screen.getByTestId('assistant-composer-send-button'));
      expect(submitted).toEqual(['إيه آخر معاملة؟']);
      if (edited)
        fireEvent.changeText(
          screen.getByTestId('assistant-composer-input'),
          'سؤال جديد'
        );
      await act(async () => {
        operation = {
          operationId: input?.operationId,
          phase: 'completed',
          conversationId: 'conv-101'
        };
        refresh();
      });
      expect(screen.getByTestId('assistant-composer-input')).toHaveProp(
        'value',
        edited ? 'سؤال جديد' : ''
      );
      expect(reset).toHaveBeenCalledTimes(1);
    }
  );

  it('allows asking directly on Android when legacy consent capabilities are disabled', () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const enable = jest.fn();
    const create = jest.fn();
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({ mutate: create });
    mockAssistantQueries.useAssistantConsent.mockReturnValue({
      data: { status: 'disabled', version: 2 }
    });
    mockAssistantQueries.useSetAssistantConsent.mockReturnValue({
      mutate: enable
    });
    mockAssistantQueries.useAssistantAvailability.mockReturnValue({
      data: {
        capabilities: {
          directRead: 'disabled',
          provider: 'disabled',
          actions: 'disabled'
        }
      }
    });
    renderWithProviders(<AssistantHomeScreen />);
    expect(screen.queryByTestId('assistant-consent-enable-button')).toBeNull();
    fireEvent.press(screen.getByTestId('suggestion-card-spending'));
    expect(create).toHaveBeenCalledTimes(1);
    expect(enable).not.toHaveBeenCalled();
    platform.restore();
  });

  it('shows the first typed question in the original chat before creation is acknowledged', () => {
    const create = jest.fn();
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
      mutate: create
    });
    renderWithProviders(<AssistantHomeScreen />);
    fireEvent.changeText(
      screen.getByTestId('assistant-ask-input'),
      'Sample safe spending?'
    );
    fireEvent.press(screen.getByTestId('assistant-ask-submit-button'));
    expect(screen.getByTestId('assistant-conversation-view')).toBeTruthy();
    expect(screen.getByText('Sample safe spending?')).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('assistant.capability.title')).toBeNull();
  });

  it('continues typing for a delayed first reply without showing failed recovery', async () => {
    const creation = {
      mutate: jest.fn(),
      isError: false,
      error: null as { code: string } | null
    };
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue(
      creation
    );
    renderWithProviders(<AssistantHomeScreen />);
    fireEvent.changeText(
      screen.getByTestId('assistant-ask-input'),
      'My first question'
    );
    fireEvent.press(screen.getByTestId('assistant-ask-submit-button'));
    await act(async () => {
      creation.isError = true;
      creation.error = { code: 'still_processing' };
      creation.mutate.mock.calls[0][1].onError(creation.error);
    });
    expect(screen.getByRole('progressbar')).toBeOnTheScreen();
    expect(screen.queryByTestId('assistant-inline-recovery')).toBeNull();
  });

  it('clears stale recovery once the exact answer arrives and refreshes the journal once', async () => {
    const refetch = jest.fn();
    const history = mockAssistantQueries.useAssistantConversation().data;
    history.responses.items[0].requestMessageId = 'already-answered';
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      isError: true, refetch,
      data: { operationId: 'op-1', conversationId: 'conv-101', messageId: 'already-answered', phase: 'accepted' }
    });
    mockAssistantQueries.useResumeAssistantQuestion.mockReturnValue({ isError: true });
    renderWithProviders(<AssistantConversationScreen conversationId="conv-101" />);
    await waitFor(() => expect(refetch).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('assistant-inline-recovery')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('keeps recovery available for a failed send after a question was accepted', () => {
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      data: {
        operationId: 'accepted-request',
        phase: 'accepted',
        conversationId: 'conv-101',
        messageId: 'accepted-message',
        question: 'My pending question'
      }
    });
    mockAssistantQueries.useAskAssistant.mockReturnValue({
      mutate: jest.fn(),
      isError: true,
      error: { code: 'network_error' }
    });
    renderWithProviders(
      <AssistantConversationScreen conversationId="conv-101" />
    );
    expect(screen.getByTestId('assistant-inline-recovery')).toBeOnTheScreen();
  });

  it.each([
    { pendingMessageIds: [] },
    { pendingMessageIds: ['answered-message'] }
  ])(
    'stops typing when the answer arrived before pending metadata refreshed: %j',
    ({ pendingMessageIds }) => {
      const history = mockAssistantQueries.useAssistantConversation().data;
      history.responses.items[0].requestMessageId = 'answered-message';
      history.pendingMessageIds = pendingMessageIds;
      history.userTurns = [
        {
          id: 'answered-message',
          content: 'My question',
          status: 'queued',
          createdAt: 1
        }
      ];
      mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
        data: {
          operationId: 'accepted-operation',
          phase: 'accepted',
          conversationId: 'conv-101',
          messageId: 'answered-message',
          question: 'My question'
        }
      });
      renderWithProviders(
        <AssistantConversationScreen conversationId="conv-101" />
      );
      expect(screen.getByTestId('assistant-message-bubble')).toBeOnTheScreen();
      expect(screen.queryByRole('progressbar')).toBeNull();
    }
  );

  it('shows a new pending chat turn even while the journal query still holds the preceding completed question', () => {
    const data = mockAssistantQueries.useAssistantConversation().data;
    data.userTurns = [
      {
        id: 'previous-request',
        content: 'Previous question',
        createdAt: 1,
        status: 'completed'
      }
    ];
    data.responses.items[0].requestMessageId = 'previous-request';
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      data: {
        operationId: 'previous-operation',
        messageId: 'previous-request',
        phase: 'completed',
        conversationId: 'conv-101'
      }
    });
    const ask = jest.fn();
    mockAssistantQueries.useAskAssistant.mockReturnValue({
      mutate: ask,
      isPending: false
    });
    renderWithProviders(
      <AssistantHomeScreen initialConversationId="conv-101" />
    );
    fireEvent.changeText(
      screen.getByTestId('assistant-composer-input'),
      'New typed financial question'
    );
    fireEvent.press(screen.getByTestId('assistant-composer-send-button'));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(screen.getByText('New typed financial question')).toBeTruthy();
    expect(screen.getByRole('progressbar')).toBeOnTheScreen();
  });

  it('resumes an unresolved original with deduplicating navigation and zero replacement questions', () => {
    const create = jest.fn();
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
      mutate: create
    });
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      data: {
        operationId: 'sample-original-key',
        phase: 'created',
        question: 'Sample original?',
        conversationId: 'sample-original-conversation'
      }
    });
    renderWithProviders(<AssistantHomeScreen />);
    fireEvent.press(screen.getByText('كم صرفت هالشهر؟'));
    fireEvent.press(screen.getByText('كم صرفت هالشهر؟'));
    expect(router.navigate).toHaveBeenCalledWith(
      '/assistant/sample-original-conversation'
    );
    expect(create).not.toHaveBeenCalled();
  });

  it.each(['failed', 'completed', null])('ignores failed status lookups when no question needs recovery (%s)', phase => {
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      isError: true,
      data: phase && { operationId: 'earlier', conversationId: 'conv-101', phase }
    });
    mockAssistantQueries.useRetryAssistantQuestion.mockReturnValue({ isError: true });
    renderWithProviders(<AssistantConversationScreen conversationId="conv-101" />);
    expect(screen.queryByTestId('assistant-inline-recovery')).toBeNull();
    expect(screen.queryByText('التحقق من حالة السؤال')).toBeNull();
  });

  it('does not retain an earlier recovery failure after the original question completed', () => {
    mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
      data: {
        operationId: 'recovered-operation',
        phase: 'completed',
        conversationId: 'conv-101'
      }
    });
    mockAssistantQueries.useResumeAssistantQuestion.mockReturnValue({
      isError: true
    });
    renderWithProviders(
      <AssistantHomeScreen initialConversationId="conv-101" />
    );
    expect(screen.queryByTestId('assistant-inline-recovery')).toBeNull();
  });

  it.each(['check', 'retry'] as const)(
    'clears the failed send only after successful original-operation %s',
    (action) => {
      const reset = jest.fn();
      mockAssistantQueries.useAskAssistant.mockReturnValue({
        mutate: jest.fn(),
        isPending: false,
        isError: true,
        error: { code: 'outcome_unknown' },
        reset
      });
      mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({
        data: {
          operationId: 'original-recovery-operation',
          phase: 'prepared',
          conversationId: 'conv-101',
          question: 'Sample income question?'
        }
      });
      let callbacks: { onSuccess?: () => void } | undefined;
      const mutate = jest.fn((_input, options) => {
        callbacks = options;
      });
      if (action === 'check')
        mockAssistantQueries.useResumeAssistantQuestion.mockReturnValue({
          mutate
        });
      else
        mockAssistantQueries.useRetryAssistantQuestion.mockReturnValue({
          mutate
        });
      renderWithProviders(
        <AssistantHomeScreen initialConversationId="conv-101" />
      );
      fireEvent.press(
        screen.getByText(
          action === 'check'
            ? 'التحقق من حالة السؤال'
            : 'إعادة إرسال السؤال نفسه'
        )
      );
      expect(mutate).toHaveBeenCalledTimes(1);
      expect(reset).not.toHaveBeenCalled();
      act(() => callbacks?.onSuccess?.());
      expect(reset).toHaveBeenCalledTimes(1);
    }
  );

  it.each([false, true])(
    'handles native Back from a conversation with router history=%s',
    (hasHistory) => {
      let back: (() => boolean | null | undefined) | undefined;
      const listener = jest
        .spyOn(BackHandler, 'addEventListener')
        .mockImplementation((_event, callback) => {
          back = callback;
          return { remove: jest.fn() };
        });
      const keyboard = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
      jest.mocked(router.canGoBack).mockReturnValue(hasHistory);
      renderWithProviders(
        <AssistantConversationScreen conversationId="conv-101" />
      );
      act(() => {
        expect(back?.()).toBe(true);
      });
      if (hasHistory) expect(router.back).toHaveBeenCalledTimes(1);
      else {
        expect(router.back).not.toHaveBeenCalled();
        expect(router.replace).toHaveBeenCalledWith('/assistant');
      }
      listener.mockRestore();
      keyboard.mockRestore();
    }
  );
});
