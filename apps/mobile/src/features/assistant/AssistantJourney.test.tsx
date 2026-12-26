import {
  AssistantHomeScreen,
  AssistantConversationScreen
} from './AssistantHomeScreen';
import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { FlatList, Platform } from 'react-native';
import { router } from 'expo-router';

import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translateDynamic as t } from '@/localization/i18n';
import { assistantDraftService } from '@/services/assistant-draft-service';
import { useAppShellStore } from '@/state/app-shell';
import AssistantRoute from '@app/assistant/index';

const { createMockAssistantService } = jest.requireActual(
  '@/services/mocks/assistant-service'
) as {
  createMockAssistantService(input?: Record<string, unknown>): any;
};
const mockAssistantRouteParams: Record<string, string> = {};
const mockAssistantQueries = jest.requireMock<Record<string, jest.Mock>>(
  './assistant-queries'
);

// Give each draft a revision, as on the device.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockAssistantRouteParams
}));
jest.mock('./assistant-queries', () => ({
  useAssistantConsent: jest.fn(),
  useAssistantInsights: jest.fn(),
  useSetAssistantConsent: jest.fn(),
  useCreateAssistantConversation: jest.fn(),
  useAssistantQuestionOperation: jest.fn(),
  useResumeAssistantQuestion: jest.fn(),
  useRetryAssistantQuestion: jest.fn(),
  useAssistantConversations: jest.fn(),
  useAssistantConversation: jest.fn(),
  useAskAssistant: jest.fn(),
  useRenameAssistantConversation: jest.fn(),
  useDeleteAssistantConversation: jest.fn(),
  useAssistantFeedback: jest.fn()
}));

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockAssistantRouteParams).forEach(
    (key) => delete mockAssistantRouteParams[key]
  );
  changeLocale('en');
  mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue({ data: null });
  mockAssistantQueries.useResumeAssistantQuestion.mockReturnValue({});
  mockAssistantQueries.useRetryAssistantQuestion.mockReturnValue({});
  mockAssistantQueries.useAssistantConsent.mockReturnValue({
    data: { status: 'enabled', version: 1 },
    isLoading: false,
    isError: false
  });
  mockAssistantQueries.useAssistantInsights.mockReturnValue({ data: [] });
  mockAssistantQueries.useSetAssistantConsent.mockReturnValue({
    mutate: jest.fn()
  });
  mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
    mutate: jest.fn(),
    error: null
  });
  mockAssistantQueries.useAssistantConversations.mockReturnValue({
    data: { items: [conversation()], nextCursor: null, total: 1 },
    isLoading: false,
    isError: false
  });
  mockAssistantQueries.useAssistantConversation.mockReturnValue({
    data: {
      conversation: conversation(),
      responses: { items: [response()], nextCursor: null, total: 1 }
    },
    isLoading: false,
    isError: false
  });
  mockAssistantQueries.useAskAssistant.mockReturnValue({ mutate: jest.fn() });
  mockAssistantQueries.useRenameAssistantConversation.mockReturnValue({
    mutate: jest.fn()
  });
  mockAssistantQueries.useDeleteAssistantConversation.mockReturnValue({
    mutate: jest.fn()
  });
  mockAssistantQueries.useAssistantFeedback.mockReturnValue({
    mutate: jest.fn()
  });
});

test.each([true, false])('returning to a report question after acceptance=%s', async (accepted) => {
  const prompt = 'Compare this period. SAR. All accounts.';
  const create = jest.fn((_input, options) => {
    if (accepted) options.onSuccess({ value: conversation() });
    else options.onError({ code: 'offline' });
    options.onSettled();
  });
  mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({ mutate: create });
  renderWithProviders(<AssistantHomeScreen initialQuestion={prompt} />);
  expect(screen.getByTestId('assistant-ask-input')).toHaveProp('value', prompt);
  await act(async () => { fireEvent.press(screen.getByTestId('assistant-ask-submit-button')); });
  fireEvent.press(screen.getByRole('button', { name: t('appShell.navigation.back') }));
  await waitFor(() =>
    expect(screen.getByTestId('assistant-ask-input')).toHaveProp('value', accepted ? '' : prompt)
  );
  expect(create).toHaveBeenCalledTimes(1);
});

test.each([
  ['check', true],
  ['retrySame', true],
  ['check', false]
] as const)('report recovery through %s with matching operation=%s', async (action, matches) => {
  const prompt = 'Compare this period';
  const operation = { data: null as null | { operationId: string; phase: string }, refetch: jest.fn() };
  const create = jest.fn(({ operationId }, options) => {
    operation.data = { operationId: matches ? operationId : 'other', phase: 'created' };
    options.onError({ code: 'still_processing' });
    options.onSettled();
  });
  const recover = jest.fn((_owner, options) => {
    operation.data = null;
    options.onSuccess({ value: { conversationId: conversation().id } });
    options.onSettled?.();
  });
  mockAssistantQueries.useAssistantQuestionOperation.mockReturnValue(operation);
  mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({ mutate: create });
  mockAssistantQueries.useResumeAssistantQuestion.mockReturnValue({ mutate: recover });
  mockAssistantQueries.useRetryAssistantQuestion.mockReturnValue({ mutate: recover });
  renderWithProviders(<AssistantHomeScreen initialQuestion={prompt} />);
  await act(async () => { fireEvent.press(screen.getByTestId('assistant-ask-submit-button')); });
  await act(async () => { fireEvent.press(screen.getByText(t(`assistant.operation.${action}`))); });
  fireEvent.press(screen.getByRole('button', { name: t('appShell.navigation.back') }));
  await waitFor(() =>
    expect(screen.getByTestId('assistant-ask-input')).toHaveProp('value', matches ? '' : prompt)
  );
  expect(create).toHaveBeenCalledTimes(1);
  expect(recover).toHaveBeenCalledTimes(1);
});

test('returning after a report send still restores a newer edit from the same draft scope', async () => {
  const previous = useAppShellStore.getState().session;
  const load = jest.spyOn(assistantDraftService, 'load').mockResolvedValue(null);
  const discard = jest.spyOn(assistantDraftService, 'discard').mockResolvedValue(undefined);
  useAppShellStore.setState({ session: { ...previous, userId: 'user_test' } as NonNullable<typeof previous> });
  try {
    const create = jest.fn((_input, options) => {
      options.onSuccess({ value: conversation() });
      options.onSettled();
    });
    mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({ mutate: create });
    renderWithProviders(<AssistantHomeScreen initialQuestion="Compare this period" />);
    await waitFor(() => expect(screen.getByTestId('assistant-ask-submit-button')).toBeEnabled());
    await act(async () => { fireEvent.press(screen.getByTestId('assistant-ask-submit-button')); });
    const scope = load.mock.calls[0][1];
    expect(scope).toMatch(/^report:/);
    expect(discard).toHaveBeenCalledWith('user_test', scope, expect.any(String));
    load.mockResolvedValue({ text: 'Newer question', revision: 'newer' });
    fireEvent.press(screen.getByRole('button', { name: t('appShell.navigation.back') }));
    await waitFor(() =>
      expect(screen.getByTestId('assistant-ask-input')).toHaveProp('value', 'Newer question')
    );
    expect(load.mock.calls.at(-1)?.[1]).toBe(scope);
    expect(create).toHaveBeenCalledTimes(1);
  } finally {
    useAppShellStore.setState({ session: previous });
  }
});

test('report entry prepares the scoped question without automatically sending or enabling consent', () => {
  Object.assign(mockAssistantRouteParams, {
    action: 'explain',
    reportContext: JSON.stringify({
      startDate: '2026-08-01',
      endDate: '2026-08-31',
      currencyCode: 'SAR',
      accountName: 'Test'
    }),
    returnTo: '/(tabs)/reports'
  });
  const create = jest.fn();
  const consent = jest.fn();
  mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
    mutate: create
  });
  mockAssistantQueries.useSetAssistantConsent.mockReturnValue({
    mutate: consent
  });
  renderWithProviders(<AssistantRoute />);
  const question = screen.getByTestId('assistant-ask-input').props.value;
  expect(question).toContain('Explain this report');
  expect(question).toContain('2026-08-01');
  expect(question).toContain('2026-08-31');
  expect(question).toContain('SAR');
  expect(question).toContain('Test');
  expect(create).not.toHaveBeenCalled();
  expect(consent).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('assistant-ask-submit-button'));
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ question }),
    expect.any(Object)
  );
});

test('does not fetch an unused conversation index on the approved landing design', () => {
  renderWithProviders(<AssistantHomeScreen />);
  expect(mockAssistantQueries.useAssistantConversations).not.toHaveBeenCalled();
});

test('keeps existing-conversation questions available without activation controls', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const ask = jest.fn((_input, options) => options?.onSuccess?.());
  const enable = jest.fn();
  mockAssistantQueries.useAskAssistant.mockReturnValue({ mutate: ask });
  mockAssistantQueries.useSetAssistantConsent.mockReturnValue({ mutate: enable });
  mockAssistantQueries.useAssistantConsent.mockReturnValue({ data: { status: 'disabled', version: 2 } });
  renderWithProviders(<AssistantConversationScreen conversationId="conversation-1" />);
  fireEvent.changeText(screen.getByTestId('assistant-composer-input'), 'Keep this private draft');
  await act(async () => { fireEvent.press(screen.getByTestId('assistant-composer-send-button')); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('assistant-consent-enable-button')).toBeNull();
  expect(enable).not.toHaveBeenCalled();
});

test.each(['not_requested', 'disabled'])('opens ready to ask when the legacy setting is %s', async status => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const create = jest.fn();
  mockAssistantQueries.useAssistantConsent.mockReturnValue({ data: { status, version: 2 }, isPending: false });
  mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({ mutate: create });
  renderWithProviders(<AssistantHomeScreen />);
  expect(screen.queryByTestId('assistant-consent-modal')).toBeNull();
  expect(screen.queryByText(t('assistant.consent.withdraw'))).toBeNull();
  fireEvent.changeText(screen.getByTestId('assistant-ask-input'), 'How much did I spend today?');
  await act(async () => { fireEvent.press(screen.getByTestId('assistant-ask-submit-button')); });
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ question: 'How much did I spend today?' }), expect.any(Object));
});

test('withdraws accumulated history after an access denial instead of keeping private message state', () => {
  mockAssistantQueries.useAssistantConversation.mockReturnValue({
    data: {
      conversation: conversation(),
      responses: { items: [response()], nextCursor: null, total: 1 }
    },
    isLoading: false,
    isError: true,
    error: { code: 'forbidden' }
  });
  renderWithProviders(
    <AssistantConversationScreen conversationId="conversation-1" />
  );
  expect(screen.queryByText(t('assistant.answer.direct'))).toBeNull();
});

test.each(['ar', 'en'] as const)(
  'keeps ordinary Assistant refresh out of the chat header in %s',
  (locale) => {
    changeLocale(locale);
    mockAssistantQueries.useAssistantConversation.mockReturnValue({
      data: {
        conversation: conversation(),
        responses: { items: [response()], nextCursor: null, total: 1 }
      },
      isError: false,
      dataUpdatedAt: 100,
      isFetching: true
    });
    renderWithProviders(
      <AssistantConversationScreen conversationId="conversation-1" />
    );
    expect(screen.getByText(t('assistant.answer.direct'))).toBeOnTheScreen();
    expect(screen.queryByText(t('coreFinance.state.refreshingSnapshot'))).toBeNull();
    expect(screen.getByTestId('assistant-composer-input')).toBeOnTheScreen();
  }
);

test.each(['ar', 'en'] as const)(
  'keeps saved Assistant answers explicitly stale after a transport failure in %s',
  (locale) => {
    changeLocale(locale);
    mockAssistantQueries.useAssistantConversation.mockReturnValue({
      data: {
        conversation: conversation(),
        responses: { items: [response()], nextCursor: null, total: 1 }
      },
      isLoading: false,
      isError: true,
      error: Error('offline'),
      dataUpdatedAt: 100,
      isFetching: false
    });
    const view = renderWithProviders(
      <AssistantConversationScreen conversationId="conversation-1" />
    );
    expect(screen.getByText(t('assistant.answer.direct'))).toBeTruthy();
    expect(
      screen.getByText(t('coreFinance.state.refreshFailedSnapshot'))
    ).toBeTruthy();
    expect(screen.queryByText(t('assistant.state.error'))).toBeNull();
    view.unmount();
  }
);

test('a reused conversation never merges the former owner’s messages into the current owner’s history', () => {
  const previous = useAppShellStore.getState().session;
  const session = {
    status: 'authenticated' as const,
    userId: 'owner-a',
    method: 'google' as const,
    issuedAt: 1,
    expiresAt: 9999999999999,
    restoration: 'restored' as const
  };
  useAppShellStore.setState({ session });
  const view = renderWithProviders(
    <AssistantConversationScreen conversationId="conversation-1" />
  );
  try {
    expect(screen.getByText(t('assistant.answer.direct'))).toBeTruthy();
    mockAssistantQueries.useAssistantConversation.mockReturnValue({
      data: {
        conversation: conversation(),
        responses: {
          items: [
            {
              ...response('response-b'),
              blocks: [{ label: 'fact', key: 'Owner B answer', values: {} }]
            }
          ],
          nextCursor: null,
          total: 1
        }
      },
      isLoading: false,
      isError: false
    });
    act(() =>
      useAppShellStore.setState({ session: { ...session, userId: 'owner-b' } })
    );
    expect(screen.getByText('Owner B answer')).toBeTruthy();
    expect(screen.queryByText(t('assistant.answer.direct'))).toBeNull();
  } finally {
    view.unmount();
    useAppShellStore.setState({ session: previous });
  }
});

test('invalid report dates do not prefill a misleading report question', () => {
  Object.assign(mockAssistantRouteParams, {
    action: 'explain',
    reportContext: JSON.stringify({
      startDate: '2026-02-30',
      endDate: '2026-02-31',
      currencyCode: 'SAR',
      accountName: null
    })
  });
  renderWithProviders(<AssistantRoute />);
  expect(screen.getByTestId('assistant-ask-input').props.value).toBe('');
});

test('home shows suggestions and required data states without activation controls', () => {
  const create = jest.fn();
  mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({
    mutate: create,
    error: { code: 'offline' }
  });
  mockAssistantQueries.useAssistantConversations.mockReturnValue({
    data: { items: [conversation()], nextCursor: null, total: 0 },
    isLoading: false,
    isError: false
  });

  renderWithProviders(<AssistantHomeScreen />);

  expect(
    screen.getByLabelText(t('appShell.navigation.assistant'))
  ).toBeTruthy();
  expect(screen.queryByText(t('assistant.consent.title'))).toBeNull();
  expect(screen.queryByText(t('assistant.privacy.transactions'))).toBeNull();
  expect(screen.getByText(t('assistant.suggestions.spending'))).toBeTruthy();
  expect(screen.queryByText('January budget help')).toBeNull();
  expect(screen.getByText(t('assistant.state.offline'))).toBeTruthy();
  expect(screen.queryByText(t('assistant.state.empty'))).toBeNull();

  fireEvent.press(screen.getByText(t('assistant.suggestions.spending')));
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ question: t('assistant.suggestions.spending') }),
    expect.objectContaining({ onSuccess: expect.any(Function) })
  );
});

test('conversation renders structured labels, evidence, limitations, feedback, report, rename, delete confirmation, and paging', () => {
  const ask = jest.fn();
  const rename = jest.fn();
  const remove = jest.fn();
  const feedback = jest.fn();
  const conversationHook = jest.fn((_id: string, cursor?: string) => ({
    data: {
      conversation: conversation(),
      responses: {
        items: [response(cursor ? 'response-2' : 'response-1')],
        nextCursor: cursor ? null : 'page-2',
        total: 2
      }
    },
    isLoading: false,
    isError: false
  }));
  mockAssistantQueries.useAssistantConversation.mockImplementation(
    conversationHook
  );
  mockAssistantQueries.useAskAssistant.mockReturnValue({
    mutate: ask,
    isPending: false
  });
  mockAssistantQueries.useRenameAssistantConversation.mockReturnValue({
    mutate: rename,
    isPending: false
  });
  mockAssistantQueries.useDeleteAssistantConversation.mockReturnValue({
    mutate: remove,
    isPending: false
  });
  mockAssistantQueries.useAssistantFeedback.mockReturnValue({
    mutate: feedback,
    isPending: false
  });

  const rendered = renderWithProviders(
    <AssistantConversationScreen conversationId="conversation-1" />
  );

  expect(screen.getByText('January budget help')).toBeTruthy();
  expect(screen.getByText(t('assistant.label.fact'))).toBeTruthy();
  expect(screen.getByText(t('assistant.answer.direct'))).toBeTruthy();
  expect(screen.queryByText('assistant.answer.direct')).toBeNull();
  expect(screen.getByText(t('assistant.label.estimate'))).toBeTruthy();
  expect(screen.getByText(t('assistant.evidence.report'))).toBeTruthy();
  expect(
    screen.getByText(t('assistant.limitation.reviewExcluded'))
  ).toBeTruthy();

  fireEvent.changeText(
    screen.getByTestId('assistant-composer-input'),
    'How can I save?'
  );
  fireEvent.changeText(
    screen.getByLabelText(t('assistant.input.rename')),
    'Renamed budget help'
  );
  fireEvent.press(screen.getByTestId('assistant-composer-send-button'));
  fireEvent.press(screen.getByText(t('assistant.action.rename')));
  fireEvent.press(screen.getByText(t('assistant.action.delete')));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText(t('assistant.action.cancelDelete')));
  fireEvent.press(screen.getByText(t('assistant.action.delete')));
  fireEvent.press(
    screen.getAllByText(t('assistant.action.confirmDelete')).at(-1)!
  );
  expect(screen.queryByText(t('assistant.feedback.helpful'))).toBeNull();
  fireEvent.press(screen.getByText(t('assistant.feedback.report')));
  const list = rendered.UNSAFE_getByType(FlatList);
  act(() => list.props.onScrollBeginDrag({ nativeEvent: { contentOffset: { y: 120 } } }));
  act(() => list.props.onStartReached());

  expect(ask).toHaveBeenCalledWith(
    expect.objectContaining({
      conversationId: 'conversation-1',
      question: 'How can I save?'
    }),
    expect.objectContaining({
      onSuccess: expect.any(Function),
      onError: expect.any(Function)
    })
  );
  expect(rename).toHaveBeenCalledWith(
    expect.objectContaining({
      id: 'conversation-1',
      title: 'Renamed budget help'
    })
  );
  expect(remove).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'conversation-1' })
  );
  expect(feedback).toHaveBeenCalledWith(
    expect.objectContaining({ responseId: 'response-1' })
  );
  expect(conversationHook).toHaveBeenCalledWith('conversation-1', 'page-2');
});

test('suggestion-to-owner journey keeps chat/cancel/stale/replay side-effect safe', async () => {
  const owners = {
    createGoal: jest.fn(async () => ({
      value: { id: 'goal-owner', version: 1 },
      affectedScopes: ['planning.goals']
    }))
  };
  const service = serviceWithOwners(owners);
  await service.setConsent(true, 1, 'consent-owner');

  const chat = await service.createConversation(
    { question: 'What did I spend?' },
    'ordinary-chat'
  );
  expect(
    (await service.getConversation(chat.value.id)).responses.items[0]
      .proposedActionIds
  ).toEqual([]);
  expect(owners.createGoal).not.toHaveBeenCalled();

  const cancelledConversation = await service.createConversation(
    { question: 'Make me a savings plan' },
    'cancel-chat'
  );
  const cancelledPreviewId = (
    await service.getConversation(cancelledConversation.value.id)
  ).responses.items[0].proposedActionIds[0];
  await service.cancelAction(cancelledPreviewId, 1, 'cancel-preview');
  expect(owners.createGoal).not.toHaveBeenCalled();

  const stale = serviceWithOwners(
    owners,
    jest.fn(async () => [{ id: 'budget-1', version: 3 }])
  );
  await stale.setConsent(true, 1, 'consent-stale-owner');
  const staleConversation = await stale.createConversation(
    { question: 'Make me a savings plan' },
    'stale-chat'
  );
  const stalePreviewId = (
    await stale.getConversation(staleConversation.value.id)
  ).responses.items[0].proposedActionIds[0];
  expect(
    (await stale.confirmAction(stalePreviewId, 1, 'stale-confirm')).value.status
  ).toBe('stale');
  expect(owners.createGoal).not.toHaveBeenCalled();

  const confirmedConversation = await service.createConversation(
    { question: 'Make me a savings plan' },
    'confirm-chat'
  );
  const confirmedPreviewId = (
    await service.getConversation(confirmedConversation.value.id)
  ).responses.items[0].proposedActionIds[0];
  const first = await service.confirmAction(
    confirmedPreviewId,
    1,
    'confirm-owner'
  );
  expect(
    await service.confirmAction(confirmedPreviewId, 1, 'confirm-owner')
  ).toEqual(first);
  expect(owners.createGoal).toHaveBeenCalledTimes(1);
});

function conversation() {
  return {
    id: 'conversation-1',
    title: 'January budget help',
    status: 'active',
    createdAt: 1,
    updatedAt: 2,
    lastResponseId: 'response-1',
    version: 1
  };
}

function response(id = 'response-1') {
  return {
    id,
    conversationId: 'conversation-1',
    question: 'What changed?',
    responseType: 'direct',
    blocks: [
      { label: 'fact', key: 'assistant.answer.direct', values: {} },
      { label: 'estimate', key: 'assistant.answer.estimate', values: {} }
    ],
    period: 'monthly:2026-01-01',
    dataAsOf: 1,
    snapshot: {
      sources: [{ kind: 'report', id: 'report-1', version: 1 }],
      values: [],
      completeness: {
        confirmed: 1,
        reviewRequired: 1,
        conflicts: 0,
        reasons: ['review_required_excluded']
      },
      reportReference: 'report-1'
    },
    limitations: ['review_required_excluded'],
    proposedActionIds: [],
    feedback: null,
    createdAt: 2
  };
}

function serviceWithOwners(
  owners: Record<string, unknown>,
  sourceVersionProvider = jest.fn(async () => [{ id: 'budget-1', version: 2 }])
) {
  return createMockAssistantService({
    now: () => 1,
    owners,
    sourceVersionProvider,
    contextProvider: jest.fn(async () => ({
      dataAsOf: 1,
      period: 'monthly:2026-01-01',
      snapshot: {
        sources: [{ kind: 'budget', id: 'budget-1', version: 2 }],
        values: [
          {
            key: 'assistant.context.budget.remaining',
            minor: 15000,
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
      }
    }))
  });
}

test.each(['first', 'suggestion', 'follow-up'])('requires explicit iPhone consent for %s questions', async entry => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const create = jest.fn();
  const ask = jest.fn();
  const enable = jest.fn();
  mockAssistantQueries.useAssistantConsent.mockReturnValue({ data: { status: 'not_requested', version: 3 } });
  mockAssistantQueries.useSetAssistantConsent.mockReturnValue({ mutate: enable });
  mockAssistantQueries.useCreateAssistantConversation.mockReturnValue({ mutate: create });
  mockAssistantQueries.useAskAssistant.mockReturnValue({ mutate: ask });
  jest.spyOn(assistantDraftService, 'load').mockResolvedValue(null);
  jest.spyOn(assistantDraftService, 'save').mockResolvedValue(undefined);
  const previousSession = useAppShellStore.getState().session;
  useAppShellStore.setState({session: {...previousSession, userId: 'user_test'} as NonNullable<typeof previousSession>});
  try {
    if (entry === 'follow-up') {
      renderWithProviders(<AssistantConversationScreen conversationId="conversation-1" />);
      await waitFor(() => expect(screen.getByTestId('assistant-composer-input')).toBeEnabled());
      fireEvent.changeText(screen.getByTestId('assistant-composer-input'), 'Private draft');
      await act(async () => { fireEvent.press(screen.getByTestId('assistant-composer-send-button')); });
    } else {
      renderWithProviders(<AssistantHomeScreen />);
      await waitFor(() => expect(screen.getByTestId('suggestion-card-spending')).toBeEnabled());
      if (entry === 'first') {
        fireEvent.changeText(screen.getByTestId('assistant-ask-input'), 'Private draft');
        await act(async () => { fireEvent.press(screen.getByTestId('assistant-ask-submit-button')); });
      } else await act(async () => { fireEvent.press(screen.getByTestId('suggestion-card-spending')); });
    }
    expect(create).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
    expect(enable).not.toHaveBeenCalled();
    if (entry === 'first') {
      fireEvent.press(screen.getByRole('button', {name: t('assistant.consent.notNow')}));
      expect(screen.queryByTestId('assistant-consent-enable-button')).toBeNull();
      expect(screen.getByTestId('assistant-ask-input')).toHaveProp('value', 'Private draft');
      expect(enable).not.toHaveBeenCalled();
      await act(async () => { fireEvent.press(screen.getByTestId('assistant-ask-submit-button')); });
    }
    fireEvent.press(screen.getByTestId('assistant-consent-enable-button'));
    const cancel = screen.getByRole('button', {name: t('assistant.consent.notNow')});
    expect(cancel).toBeDisabled();
    fireEvent.press(cancel);
    expect(screen.getByTestId('assistant-consent-modal')).toBeOnTheScreen();
    act(() => enable.mock.calls[0][1].onSuccess());
    expect(screen.queryByTestId('assistant-consent-modal')).toBeNull();
    expect(enable).toHaveBeenCalledWith(expect.objectContaining({enabled:true,expectedVersion:3, ownerId:'user_test'}), expect.any(Object));
  } finally {
    useAppShellStore.setState({session: previousSession});
    jest.restoreAllMocks();
  }
});

describe('iPhone assistant consent dialog', () => {
  const setDecision = jest.fn();
  const refetch = jest.fn();
  let previousSession: ReturnType<typeof useAppShellStore.getState>['session'];
  const consent = (status: string, extra = {}) =>
    mockAssistantQueries.useAssistantConsent.mockReturnValue({ data: { status, version: 3 }, refetch, ...extra });
  const ask = async () => {
    await waitFor(() => expect(screen.getByTestId('suggestion-card-spending')).toBeEnabled());
    await act(async () => { fireEvent.press(screen.getByTestId('suggestion-card-spending')); });
  };

  beforeEach(() => {
    setDecision.mockReset();
    refetch.mockReset();
    jest.mocked(router.push).mockClear();
    jest.replaceProperty(Platform, 'OS', 'ios');
    mockAssistantQueries.useSetAssistantConsent.mockReturnValue({ mutate: setDecision });
    jest.spyOn(assistantDraftService, 'load').mockResolvedValue(null);
    jest.spyOn(assistantDraftService, 'save').mockResolvedValue(undefined);
    previousSession = useAppShellStore.getState().session;
    useAppShellStore.setState({ session: { ...previousSession, userId: 'user_test' } as NonNullable<typeof previousSession> });
  });
  afterEach(() => {
    useAppShellStore.setState({ session: previousSession });
    jest.restoreAllMocks();
  });

  test('names the recipients one tap away and closes before opening the policy', async () => {
    consent('not_requested');
    renderWithProviders(<AssistantHomeScreen />);
    expect(screen.queryByTestId('assistant-manage-consent')).toBeNull();
    await ask();
    expect(screen.getByText(t('assistant.privacy.transactions'))).toBeOnTheScreen();
    expect(screen.queryByText(/OpenRouter/)).toBeNull();
    fireEvent.press(screen.getByTestId('assistant-consent-recipients'));
    for (const name of [/OpenAI/, /Microsoft Azure/, /Google Gemini/, /OpenRouter/])
      expect(screen.getByText(name)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: t('privacy.details') }));
    expect(screen.queryByTestId('assistant-consent-modal')).toBeNull();
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(public)/legal', params: { document: 'privacy' } });
    expect(setDecision).not.toHaveBeenCalled();
  });

  test('turns the assistant off from the header and keeps a failed attempt retryable', async () => {
    consent('enabled');
    renderWithProviders(<AssistantHomeScreen />);
    expect(screen.queryByText(t('assistant.consent.withdraw'))).toBeNull();
    fireEvent.press(screen.getByTestId('assistant-manage-consent'));
    expect(screen.getByText(t('assistant.consent.enabled'))).toBeOnTheScreen();
    expect(screen.queryByTestId('assistant-consent-enable-button')).toBeNull();
    fireEvent.press(screen.getByTestId('assistant-consent-withdraw-button'));
    expect(setDecision).toHaveBeenCalledWith(expect.objectContaining({ enabled: false, expectedVersion: 3 }), expect.any(Object));
    act(() => setDecision.mock.calls[0][1].onError());
    expect(screen.getByTestId('assistant-consent-modal')).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: t('appShell.navigation.close') }));
    expect(screen.queryByTestId('assistant-manage-consent')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: t('assistant.consent.retryWithdrawal') }));
    expect(setDecision).toHaveBeenCalledTimes(2);
    act(() => setDecision.mock.calls[1][1].onSuccess());
    expect(screen.queryByTestId('assistant-consent-modal')).toBeNull();
    expect(screen.queryByText(t('assistant.consent.retryWithdrawal'))).toBeNull();
  });

  test('closes by itself when a saved consent arrives late and never offers a decision before it loads', async () => {
    let load = () => undefined as void;
    mockAssistantQueries.useAssistantConsent.mockImplementation(() => {
      const [loaded, setLoaded] = React.useState(false);
      load = () => setLoaded(true);
      return { data: loaded ? { status: 'enabled', version: 3 } : undefined, refetch };
    });
    renderWithProviders(<AssistantHomeScreen />);
    await ask();
    expect(screen.getByTestId('assistant-consent-enable-button')).toBeDisabled();
    act(() => load());
    expect(screen.queryByTestId('assistant-consent-modal')).toBeNull();
    expect(screen.getByTestId('assistant-manage-consent')).toBeOnTheScreen();
    expect(setDecision).not.toHaveBeenCalled();
  });
});
