import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  AppState,
  FlatList,
  PixelRatio,
  Pressable,
  Text,
  type AppStateStatus
} from 'react-native';
import * as ExpoLocalization from 'expo-localization';
import { renderWithProviders } from '@/test-utils/render';
import { changeLocale, translate } from '@/localization/i18n';
import { AssistantConversationView } from './AssistantConversationView';
import type { AssistantResponse } from '@/domain/assistant';

describe('AssistantConversationView', () => {
  it('uses the existing status area for a submission failure and retains the typed question', async () => {
    const onSendMessage = jest.fn(async () => false);
    renderWithProviders(
      <AssistantConversationView
        conversationId="conversation-1"
        responses={[]}
        onSendMessage={onSendMessage}
        error="Safe failure"
      />
    );
    expect(screen.getByText('Safe failure')).toBeTruthy();
    fireEvent.changeText(
      screen.getByTestId('assistant-composer-input'),
      'Retained question'
    );
    await act(async () => {
      fireEvent.press(screen.getByTestId('assistant-composer-send-button'));
    });
    expect(screen.getByTestId('assistant-composer-input').props.value).toBe(
      'Retained question'
    );
  });
  beforeEach(() => {
    changeLocale('ar');
  });

  afterEach(() => jest.restoreAllMocks());

  const mockResponse: AssistantResponse = {
    id: 'response-1',
    conversationId: 'conversation-1',
    question: 'كم أنفقت هذا الشهر؟',
    responseType: 'direct',
    blocks: [{ label: 'fact', key: 'assistant.answer.direct', values: {} }],
    period: 'monthly:2026-05-01',
    dataAsOf: Date.now(),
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
    createdAt: Date.now()
  };

  it('follows the latest layout without pulling readers away from older messages', () => {
    const loadOlder = jest.fn();
    const view = renderWithProviders(
      <AssistantConversationView conversationId="history" responses={[mockResponse]}
        onSendMessage={jest.fn()} onLoadOlder={loadOlder} />
    );
    const list = view.UNSAFE_getByType(FlatList);
    const scroll = jest.spyOn(list.instance, 'scrollToEnd').mockImplementation(() => {});
    list.props.onContentSizeChange(360, 1600);
    expect(scroll).toHaveBeenCalledTimes(1);
    list.props.onStartReached();
    expect(loadOlder).not.toHaveBeenCalled();
    const event = (y: number) => ({ nativeEvent: {
      contentOffset: { y }, layoutMeasurement: { height: 600 }, contentSize: { height: 1600 }
    } });
    list.props.onScrollBeginDrag(event(1000));
    list.props.onScroll(event(15));
    list.props.onStartReached();
    expect(loadOlder).toHaveBeenCalledTimes(1);
    list.props.onContentSizeChange(360, 2000);
    expect(scroll).toHaveBeenCalledTimes(1);
    list.props.onScroll(event(995));
    list.props.onLayout();
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('identifies each local date once in a multi-day conversation', () => {
    changeLocale('en');
    const days = [new Date(2026, 6, 11, 9), new Date(2026, 6, 11, 10), new Date(2026, 6, 12, 9)];
    const turns = days.map((date, i) => ({
      id: String(i), content: 'Question ' + i, createdAt: date.getTime(), status: 'completed' as const
    }));
    renderWithProviders(<AssistantConversationView conversationId="demo" responses={[]} userTurns={turns} onSendMessage={async () => false} />);
    expect(screen.getAllByText('July 11, 2026')).toHaveLength(1);
    expect(screen.getAllByText('July 12, 2026')).toHaveLength(1);
  });

  it('does not repeat native per-message date formatting when only the pending indicator changes', () => {
    changeLocale('en');
    jest.spyOn(ExpoLocalization, 'getCalendars').mockReturnValue([
      {
        calendar: ExpoLocalization.CalendarIdentifier.GREGORY,
        timeZone: 'UTC',
        firstWeekday: 1,
        uses24hourClock: true
      }
    ]);
    const nativeClock = jest.spyOn(Date.prototype, 'toLocaleTimeString');
    const timestamp = new Date(2026, 7, 9, 15, 5).getTime();
    const responses = [
      { ...mockResponse, createdAt: timestamp, requestCreatedAt: timestamp }
    ];
    const onSendMessage = async () => false;
    function Journey() {
      const [isSending, setSending] = React.useState(false);
      return (
        <>
          <Pressable onPress={() => setSending(true)}>
            <Text>Send next</Text>
          </Pressable>
          <AssistantConversationView
            conversationId="conversation-1"
            responses={responses}
            onSendMessage={onSendMessage}
            isSending={isSending}
          />
        </>
      );
    }
    const view = renderWithProviders(<Journey />);
    try {
      expect(screen.getAllByText('15:05')).toHaveLength(2);
      const initialFormats = nativeClock.mock.calls.length;
      fireEvent.press(screen.getByText('Send next'));
      expect(
        screen.getByTestId('assistant-thinking-indicator')
      ).toBeOnTheScreen();
      expect(screen.getAllByText('15:05')).toHaveLength(2);
      expect(nativeClock.mock.calls.length).toBe(initialFormats);
    } finally {
      view.unmount();
    }
  });

  it('refreshes both message clocks from the device hour preference after foregrounding', () => {
    changeLocale('en');
    const calendar = {
      calendar: ExpoLocalization.CalendarIdentifier.GREGORY,
      timeZone: 'UTC',
      firstWeekday: 1,
      uses24hourClock: true
    };
    const calendars = jest
      .spyOn(ExpoLocalization, 'getCalendars')
      .mockReturnValue([calendar]);
    const lifecycle = jest.spyOn(AppState, 'addEventListener');
    const timestamp = new Date(2026, 7, 9, 15, 5).getTime();
    renderWithProviders(
      <AssistantConversationView
        conversationId="clock-check"
        responses={[
          {
            ...mockResponse,
            conversationId: 'clock-check',
            createdAt: timestamp,
            requestCreatedAt: timestamp
          }
        ]}
        onSendMessage={jest.fn()}
      />
    );
    expect(screen.getAllByText('15:05')).toHaveLength(2);
    calendars.mockReturnValue([{ ...calendar, uses24hourClock: false }]);
    act(() => {
      for (const [event, listener] of lifecycle.mock.calls) {
        if (event === 'change')
          (listener as (state: AppStateStatus) => void)('active');
      }
    });
    expect(screen.getAllByText('03:05 PM')).toHaveLength(2);
  });

  it('renders the question and direct answer without an automatic insight card', async () => {
    const onSendMessage = jest.fn(async () => true);

    renderWithProviders(
      <AssistantConversationView
        conversationId="conversation-1"
        responses={[mockResponse]}
        onSendMessage={onSendMessage}
      />
    );

    expect(screen.getByTestId('assistant-header-banner')).toBeTruthy();
    expect(
      screen.getAllByText('كم أنفقت هذا الشهر؟').length
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(translate('assistant.answer.direct'))).toBeTruthy();
    expect(screen.queryByTestId('financial-insight-card')).toBeNull();
    expect(screen.getByTestId('assistant-composer')).toBeTruthy();

    // Type in composer and send
    fireEvent.changeText(
      screen.getByTestId('assistant-composer-input'),
      'ما هي خطة الادخار؟'
    );
    await act(async () => {
      fireEvent.press(screen.getByTestId('assistant-composer-send-button'));
    });
    expect(onSendMessage).toHaveBeenCalledWith('ما هي خطة الادخار؟');
  });

  it('handles follow up suggestion press', () => {
    const onSendMessage = jest.fn();

    renderWithProviders(
      <AssistantConversationView
        conversationId="conversation-1"
        responses={[mockResponse]}
        onSendMessage={onSendMessage}
      />
    );

    fireEvent.press(screen.getByTestId('follow-up-highest'));
    expect(onSendMessage).toHaveBeenCalledWith(
      translate('assistant.suggestions.highest')
    );
  });

  it('shows the complete restored Arabic budget question without a false typing state', () => {
    const question = 'كيف ميزانيتي؟';
    renderWithProviders(
      <AssistantConversationView
        conversationId="budget"
        responses={[]}
        userTurns={[{ id: 'question', status: 'unknown', content: question, createdAt: 1 }]}
        onSendMessage={jest.fn()}
        functionalStatus={<Text>Check the request</Text>}
        isSending
      />
    );
    expect(screen.getByText(question)).toHaveStyle({ writingDirection: 'rtl' });
    expect(screen.getByText('Check the request')).toBeTruthy();
    expect(screen.queryByLabelText(translate('assistant.thinking'))).toBeNull();
    expect(screen.getByTestId('assistant-composer-send-button')).toBeDisabled();
  });

  it('shows thinking indicator when isSending is true', () => {
    renderWithProviders(
      <AssistantConversationView
        conversationId="conversation-1"
        responses={[mockResponse]}
        onSendMessage={jest.fn()}
        isSending
      />
    );

    expect(screen.getByTestId('assistant-thinking-indicator')).toBeTruthy();
  });

  it.each(['ar', 'en'] as const)(
    'stacks the conversation banner at 200%% text in %s',
    (locale) => {
      jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2);
      changeLocale(locale);
      renderWithProviders(
        <AssistantConversationView
          conversationId="conversation-1"
          responses={[]}
          onSendMessage={jest.fn()}
        />
      );

      expect(screen.getByTestId('assistant-header-banner')).toHaveStyle({
        alignItems: 'stretch',
        flexDirection: 'column'
      });
      expect(
        screen.getByText(translate('assistant.chat.banner.subtitle')).props
          .numberOfLines
      ).toBeUndefined();
    }
  );
});
