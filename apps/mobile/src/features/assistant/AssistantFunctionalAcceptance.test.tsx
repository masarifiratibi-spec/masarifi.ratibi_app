import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { FoundationProviders } from '@/state/FoundationProviders';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translateDynamic as t } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { AssistantLanding } from './AssistantLanding';
import { AssistantConversationView } from './AssistantConversationView';
import { AssistantMessageBubble } from './components/AssistantMessageBubble';
import type { AssistantResponse } from '@/domain/assistant';
import { BackHandler, Keyboard } from 'react-native';
import {
  assistantCapabilityState,
  AssistantQuestionRecovery
} from './AssistantFunctionalStatus';
import { mergeAssistantRows } from './AssistantHomeScreen';
import { FinancialInsightCard } from './components/FinancialInsightCard';

const response: AssistantResponse = {
  id: 'sample-answer',
  conversationId: 'sample-chat',
  question: 'Sample spending?',
  responseType: 'direct',
  blocks: [{ label: 'fact', key: 'Sample expenses 270.00 SAR', values: {} }],
  period: '2026-10-01/2026-10-31',
  dataAsOf: Date.parse('2026-10-07T06:00:00Z'),
  snapshot: {
    sources: [
      {
        kind: 'ledger',
        id: 'LEDGER-1',
        version: 9,
        asOf: '2026-10-07T06:00:00Z'
      }
    ],
    values: [
      {
        key: 'expense',
        exactMinor: '27000',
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
    reportReference: null
  },
  limitations: ['next_installment_only'],
  proposedActionIds: [],
  feedback: null,
  createdAt: Date.parse('2026-10-07T06:01:00Z')
};

beforeEach(() => {
  changeLocale('en');
  usePreferenceStore.setState({ hideBalances: false });
});
afterEach(() => jest.restoreAllMocks());

it('preserves loaded older rows across a new latest-page result and deduplicates updates', () => {
  const older = [
    { id: 'old', createdAt: 1, content: 'old' },
    { id: 'new', createdAt: 2, content: 'pending' }
  ];
  const merged = mergeAssistantRows(older, [
    { id: 'new', createdAt: 2, content: 'complete' },
    { id: 'latest', createdAt: 3, content: 'latest' }
  ]);
  expect(merged.map((row) => [row.id, row.content])).toEqual([
    ['old', 'old'],
    ['new', 'complete'],
    ['latest', 'latest']
  ]);
});

it('uses Back first to dismiss the keyboard and then leave the conversation', () => {
  const back = jest.fn();
  const visible = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  let pressBack = () => false;
  jest
    .spyOn(BackHandler, 'addEventListener')
    .mockImplementation((_event, callback) => {
      pressBack = callback as () => boolean;
      return { remove: jest.fn() };
    });
  renderWithProviders(
    <AssistantConversationView
      conversationId="sample-chat"
      responses={[]}
      onSendMessage={jest.fn()}
      onBack={back}
    />
  );
  pressBack();
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(back).not.toHaveBeenCalled();
  visible.mockReturnValue(false);
  const arrow = screen.getByRole('button', { name: t('appShell.navigation.back') });
  fireEvent.press(arrow);
  expect(back).toHaveBeenCalledTimes(1);
  pressBack();
  expect(back).toHaveBeenCalledTimes(2);
});

it('shows unknown recovery with a distinct status check and explicit same-operation retry', () => {
  const check = jest.fn(),
    retry = jest.fn();
  renderWithProviders(
    <AssistantQuestionRecovery
      operation={{
        operationId: 'sample-operation',
        question: 'Sample question',
        conversationId: null,
        messageId: null,
        phase: 'prepared'
      }}
      onCheck={check}
      onRetry={retry}
    />
  );
  expect(screen.queryByText('Sample question')).toBeNull();
  expect(screen.queryByText(t('assistant.operation.title'))).toBeNull();
  fireEvent.press(screen.getByText(t('assistant.operation.check')));
  expect(check).toHaveBeenCalledTimes(1);
  expect(retry).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText(t('assistant.operation.retrySame')));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('keeps both recovery actions disabled while the current request is in flight', () => {
  const check = jest.fn(), retry = jest.fn();
  renderWithProviders(
    <AssistantQuestionRecovery
      operation={{
        operationId: 'recovering',
        question: 'Sample question',
        conversationId: null,
        messageId: null,
        phase: 'prepared'
      }}
      loading
      onCheck={check}
      onRetry={retry}
    />
  );
  for (const name of [t('assistant.operation.check'), t('assistant.operation.retrySame')]) {
    const button = screen.getByRole('button', { name });
    expect(button).toBeDisabled();
    expect(button).toHaveStyle({ minHeight: 56 });
    fireEvent.press(button);
  }
  expect(check).not.toHaveBeenCalled();
  expect(retry).not.toHaveBeenCalled();
});

it('separates available financial reads from disabled advice and unknown actions', () => {
  expect(
    assistantCapabilityState({
      status: 'disabled',
      remainingQuestions: 10,
      capabilities: {
        directRead: 'available',
        provider: 'disabled',
        actions: 'unknown'
      }
    })
  ).toEqual({
    directRead: 'available',
    provider: 'disabled',
    actions: 'unknown'
  });
});

it('shows trends and categories only inside the assistant without changing preferences', () => {
  usePreferenceStore.setState({ hideBalances: true });
  renderWithProviders(
    <FinancialInsightCard
      totalMinor={27000}
      categoryName="Sample private category"
      categoryMinor={1000}
      trendPercentage={8}
    />
  );
  expect(screen.getByText('%8')).toBeTruthy();
  expect(screen.getByText('Sample private category')).toBeTruthy();
});

it('restores the original landing without a new history card', () => {
  const select = jest.fn();
  renderWithProviders(
    <AssistantLanding
      onAskQuestion={jest.fn()}
      conversations={[{ id: 'sample-chat', title: 'Sample history' }]}
      onSelectConversation={select}
    />
  );
  expect(screen.queryByText('Sample history')).toBeNull();
  expect(screen.queryByText(t('assistant.history.title'))).toBeNull();
  expect(select).not.toHaveBeenCalled();
});

it('renders pending and failed questions without requiring an answer', () => {
  renderWithProviders(
    <AssistantConversationView
      conversationId="sample-chat"
      responses={[]}
      onSendMessage={jest.fn()}
      userTurns={[
        {
          id: 'sample-pending',
          content: 'Sample pending question',
          status: 'queued',
          createdAt: 1
        },
        {
          id: 'sample-failed',
          content: 'Sample failed question',
          status: 'failed',
          createdAt: 2
        }
      ]}
    />
  );
  expect(screen.getByText('Sample pending question')).toBeTruthy();
  expect(screen.getByText('Sample failed question')).toBeTruthy();
  expect(screen.getByText(t('assistant.messageStatus.failed'))).toBeTruthy();
});

it('keeps typing dots through queue and processing, replacing them with the answer', () => {
  const props = {
    conversationId: 'sample-chat',
    responses: [],
    onSendMessage: jest.fn(),
    userTurns: [
      { id: 'request', content: 'My question', status: 'queued', createdAt: 1 }
    ]
  };
  const view = render(<AssistantConversationView {...props} />, {
    wrapper: FoundationProviders
  });
  expect(screen.getByRole('progressbar')).toHaveAccessibilityState({
    busy: true
  });
  expect(screen.queryByText(t('assistant.messageStatus.pending'))).toBeNull();
  expect(screen.queryByText(t('assistant.thinking'))).toBeNull();
  view.rerender(
    <AssistantConversationView
      {...props}
      userTurns={[{ ...props.userTurns[0], status: 'processing' }]}
    />
  );
  expect(screen.getByRole('progressbar')).toBeTruthy();
  view.rerender(
    <AssistantConversationView
      {...props}
      responses={[{ ...response, requestMessageId: 'request' }]}
    />
  );
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByText('Sample expenses 270.00 SAR')).toBeTruthy();
});

it('replaces interim facts with the completed answer while history loads', () => {
  renderWithProviders(
    <AssistantConversationView
      conversationId="sample-chat"
      responses={[]}
      userTurns={[{ id: 'request', content: 'Latest?', status: 'queued', createdAt: 1 }]}
      onSendMessage={jest.fn()}
      isSending
      facts="Earlier facts"
      completedReply={{ id: 'answer', blocks: [{ label: 'fact', key: 'Final answer', values: {} }] }}
    />
  );
  expect(screen.getByText('Final answer')).toBeTruthy();
  expect(screen.queryByText('Earlier facts')).toBeNull();
  expect(screen.queryByTestId('assistant-thinking-indicator')).toBeNull();
});

it('uses typing dots during initial submission even with an accepted recovery footer', () => {
  renderWithProviders(
    <AssistantConversationView
      conversationId="sample-chat"
      responses={[]}
      onSendMessage={jest.fn()}
      isSending
      functionalStatus={
        <AssistantQuestionRecovery
          operation={{
            operationId: 'accepted-question',
            question: 'My question',
            conversationId: 'sample-chat',
            messageId: 'request',
            phase: 'accepted'
          }}
          onCheck={jest.fn()}
        />
      }
    />
  );
  expect(screen.getByRole('progressbar')).toBeTruthy();
  expect(screen.queryByText(t('assistant.operation.state.pending'))).toBeNull();
  expect(screen.queryByText(t('assistant.operation.check'))).toBeNull();
});

it('retains evidence internally without adding new answer fields and explains limitations', () => {
  renderWithProviders(<AssistantMessageBubble response={response} />);
  expect(response.period).toBe('2026-10-01/2026-10-31');
  expect(response.snapshot.sources[0]).toMatchObject({
    id: 'LEDGER-1',
    version: 9
  });
  expect(screen.queryByText(t('assistant.evidence.title'))).toBeNull();
  expect(screen.queryByText('next_installment_only')).toBeNull();
  expect(
    screen.getByText(t('assistant.limitation.next_installment_only'))
  ).toBeTruthy();
});

it('shows the financial answer inside chat without changing global masking', () => {
  usePreferenceStore.setState({ hideBalances: true });
  renderWithProviders(<AssistantMessageBubble response={response} />);
  expect(screen.getByText('Sample expenses 270.00 SAR')).toBeTruthy();
  expect(screen.queryByText('••••')).toBeNull();
  expect(usePreferenceStore.getState().hideBalances).toBe(true);
});

it('omits voting actions from ordinary answers', () => {
  renderWithProviders(<AssistantMessageBubble response={response} />);
  expect(screen.queryByLabelText(t('assistant.feedback.helpful'))).toBeNull();
  expect(
    screen.queryByLabelText(t('assistant.feedback.notHelpful'))
  ).toBeNull();
});

it('shows the landing budget even with balances hidden elsewhere', () => {
  usePreferenceStore.setState({ hideBalances: true });
  renderWithProviders(
    <AssistantLanding
      onAskQuestion={jest.fn()}
      insight={{
        id: 'sample-insight',
        kind: 'budget_threshold',
        budgetName: 'Sample private budget 300 SAR',
        currency: 'SAR',
        spentMinor: 27000,
        budgetMinor: 30000,
        remainingMinor: 3000,
        utilizationBps: 9000,
        createdAt: 1,
        expiresAt: Date.now() + 10000
      }}
    />
  );
  expect(screen.getByText('270.00 SAR')).toBeTruthy();
  expect(screen.getByText('Sample private budget 300 SAR')).toBeTruthy();
});

it.each([null, 'completed', 'failed'] as const)(
  'does not turn a stale check error into a recovery prompt for %s',
  (phase) => {
    renderWithProviders(
      <AssistantQuestionRecovery
        operation={phase && {
          operationId: 'settled', question: 'Question', phase,
          conversationId: 'conv-101', messageId: 'answer'
        }}
        error
        onCheck={jest.fn()}
      />
    );
    expect(screen.queryByTestId('assistant-inline-recovery')).toBeNull();
  }
);
