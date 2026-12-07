import React from 'react';
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppState, type AppStateStatus } from 'react-native';

import {
  createMockVoiceAnalyzerService,
  voiceAnalyzerService
} from '@/services/mocks/voice-analyzer-service';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import {
  fixtureProposalGroup,
  fixtureTranscript
} from '@/services/mocks/voice-fixtures';
import { useVoiceCaptureStore } from '@/state/voice-capture';
import { usePreferenceStore } from '@/state/preferences';
import { useAppShellStore } from '@/state/app-shell';
import { voiceRecorderService } from '@/services/platform/voice-recorder-service';
import type { NotificationSourceEvent } from '@/services/contracts/assistant-notifications-service';
import { VoiceCaptureError } from '@/services/contracts/voice-capture-service';
import {
  assessment,
  type VoiceProposalGroup,
  type VoiceScenario
} from '@/domain/voice-capture';
import { useVoiceCapture } from './useVoiceCapture';
import { VoiceCaptureProvider } from './VoiceCaptureRuntime';
import { authenticatedSession } from '@/test-utils/app-shell-fixtures';
import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import { createLiveVoiceApiService } from '@/services/live/voice-api-service';
import { translate } from '@/localization/i18n';

const mockCreateFromSource = jest.fn();

it('starts an automatic native recorder directly from a granted hint without a redundant UI probe', async () => {
  const previousQueue = voiceAnalyzerService.queueBatch;
  voiceAnalyzerService.queueBatch = jest
    .fn()
    .mockResolvedValue('unused-capture');
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockRejectedValue(new Error('redundant UI permission probe'));
  jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({ id: 'direct-recording', startedAt: Date.now() });
  jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    await act(async () => {});
    act(() =>
      useVoiceCaptureStore
        .getState()
        .patch({ state: 'ready', permission: 'granted' })
    );
    await act(async () => result.current.start());
    expect(result.current.session).toMatchObject({
      state: 'recording',
      recordingId: 'direct-recording'
    });
  } finally {
    unmount();
    voiceAnalyzerService.queueBatch = previousQueue;
  }
});

it.each([
  ['permission_denied', 'denied'],
  ['permission_permanent', 'permanently_denied']
] as const)(
  'retires a stale granted hint when native start reports %s',
  async (code, permission) => {
    jest
      .spyOn(voiceRecorderService, 'getPermission')
      .mockResolvedValue('granted');
    jest
      .spyOn(voiceRecorderService, 'start')
      .mockRejectedValue(new VoiceCaptureError(code));
    const { result, unmount } = renderVoiceHook('on-demand');
    try {
      await act(async () => {});
      act(() =>
        useVoiceCaptureStore
          .getState()
          .patch({ state: 'ready', permission: 'granted' })
      );
      await act(async () => result.current.start());
      expect(result.current.session).toMatchObject({
        state: 'failed',
        permission,
        errorCode: code,
        recordingId: null
      });
    } finally {
      unmount();
    }
  }
);

it('queues the full minute once on native completion using the account selected at recording start', async () => {
  const account = '10000000-0000-4000-8000-000000000001';
  const previousQueue = voiceAnalyzerService.queueBatch;
  const previousRun = voiceAnalyzerService.runBatch;
  const queue = jest.fn().mockResolvedValue('capture-account');
  voiceAnalyzerService.queueBatch = queue;
  voiceAnalyzerService.runBatch = jest
    .fn()
    .mockReturnValue(new Promise(() => undefined));
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  let complete!: () => void;
  const finished = new Promise<void>((resolve) => { complete = resolve; });
  jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({ id: 'account-recording', startedAt: Date.now(), finished });
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'file://account.m4a',
    durationMs: 60_000,
    recordedAt: Date.now(),
    contentType: 'audio/m4a'
  });
  useCoreFinanceViewState.setState({ selectedAccountId: account });
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    await act(async () => result.current.start());
    useCoreFinanceViewState.setState({
      selectedAccountId: '10000000-0000-4000-8000-000000000002'
    });
    await act(async () => { complete(); });
    expect(queue).toHaveBeenCalledTimes(1);
    expect(queue.mock.calls[0][0]).toMatchObject({ durationMs: 60_000 });
    expect(queue.mock.calls[0][3]).toBe(account);
  } finally {
    unmount();
    useCoreFinanceViewState.setState({ selectedAccountId: null });
    voiceAnalyzerService.queueBatch = previousQueue;
    voiceAnalyzerService.runBatch = previousRun;
  }
});

it('hands audio to an independent batch and permits another recording without deleting that audio', async () => {
  const priorQueue = voiceAnalyzerService.queueBatch;
  const priorRun = voiceAnalyzerService.runBatch;
  voiceAnalyzerService.queueBatch = jest.fn().mockResolvedValue('capture-a');
  voiceAnalyzerService.runBatch = jest
    .fn()
    .mockReturnValue(new Promise(() => undefined));
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://batch-a',
    durationMs: 3000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({ id: 'recording-b', startedAt: Date.now() });
  jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const remove = jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    act(() =>
      useVoiceCaptureStore.getState().patch({
        state: 'recording',
        permission: 'granted',
        recordingId: 'recording-a'
      })
    );
    await act(async () => result.current.stop());
    expect(result.current.session).toMatchObject({
      state: 'ready',
      durationMs: 0,
      audioReference: null,
      group: null,
      transcript: null
    });
    expect(result.current.batches.pendingIds).toEqual(['capture-a']);
    await act(async () => result.current.start());
    expect(result.current.session.state).toBe('recording');
    await act(async () => result.current.cancelRecording());
    expect(remove).not.toHaveBeenCalledWith('private://batch-a');
  } finally {
    unmount();
    voiceAnalyzerService.queueBatch = priorQueue;
    voiceAnalyzerService.runBatch = priorRun;
  }
});

jest.mock('@/services/engagement-service', () => ({
  notificationService: {
    createFromSource: (event: unknown) => mockCreateFromSource(event)
  }
}));

it('does not delete audio while durable handoff is pending and cancels the handed-off operation', async () => {
  const priorQueue = voiceAnalyzerService.queueBatch;
  const priorRun = voiceAnalyzerService.runBatch;
  const priorCancel = voiceAnalyzerService.cancelBatch;
  let release: (_id: string) => void = () => undefined;
  voiceAnalyzerService.queueBatch = jest.fn(
    () =>
      new Promise<string>((resolve) => {
        release = resolve;
      })
  );
  voiceAnalyzerService.runBatch = jest
    .fn()
    .mockReturnValue(new Promise(() => undefined));
  const cancel = jest.fn().mockResolvedValue(null);
  voiceAnalyzerService.cancelBatch = cancel;
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://handoff',
    durationMs: 1000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const remove = jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  const { result, unmount } = renderVoiceHook('on-demand');
  let stopping = Promise.resolve();
  try {
    act(() => {
      useVoiceCaptureStore.getState().patch({
        state: 'recording',
        permission: 'granted',
        recordingId: 'handoff'
      });
      stopping = result.current.stop();
    });
    await waitFor(() =>
      expect(voiceAnalyzerService.queueBatch).toHaveBeenCalled()
    );
    await act(async () => result.current.cancelRecording());
    expect(remove).not.toHaveBeenCalledWith('private://handoff');
    await act(async () => {
      release('capture-a');
      await stopping;
    });
    expect(cancel).toHaveBeenCalledWith('capture-a');
    expect(remove).not.toHaveBeenCalledWith('private://handoff');
  } finally {
    unmount();
    voiceAnalyzerService.queueBatch = priorQueue;
    voiceAnalyzerService.runBatch = priorRun;
    voiceAnalyzerService.cancelBatch = priorCancel;
  }
});

it('publishes Ready after backgrounding during v3 handoff without entering legacy recovery', async () => {
  useAppShellStore.setState({ session: authenticatedSession });
  const priorQueue = voiceAnalyzerService.queueBatch;
  const priorRun = voiceAnalyzerService.runBatch;
  const priorRecovery = voiceAnalyzerService.recoverPending;
  const priorKind = voiceAnalyzerService.metadata.kind;
  voiceAnalyzerService.metadata.kind = 'live';
  let release!: (id: string) => void;
  voiceAnalyzerService.queueBatch = jest.fn(
    () =>
      new Promise<string>((resolve) => {
        release = resolve;
      })
  );
  voiceAnalyzerService.runBatch = jest.fn(() => new Promise(() => undefined));
  const legacyRecovery = jest.fn(() => new Promise<null>(() => undefined));
  voiceAnalyzerService.recoverPending = legacyRecovery;
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_event, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    });
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://background-handoff',
    durationMs: 1000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  const start = jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({ id: 'next-capture', startedAt: Date.now() });
  jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const remove = jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  const { result, unmount } = renderVoiceHook('on-demand');
  let stopping!: Promise<void>;
  try {
    await waitFor(() => expect(legacyRecovery).toHaveBeenCalledTimes(1));
    act(() => {
      useVoiceCaptureStore.getState().patch({
        state: 'recording',
        permission: 'granted',
        recordingId: 'prior-capture'
      });
      stopping = result.current.stop();
    });
    await waitFor(() =>
      expect(voiceAnalyzerService.queueBatch).toHaveBeenCalledTimes(1)
    );
    act(() => listeners.forEach((listener) => listener('background')));
    await act(async () => {
      release('durable-capture');
      await stopping;
    });
    expect(result.current.session.state).toBe('ready');
    expect(voiceAnalyzerService.runBatch).not.toHaveBeenCalled();
    act(() => listeners.forEach((listener) => listener('active')));
    let starting!: Promise<void>;
    act(() => { starting = result.current.start(); });
    fireEvent.press(await screen.findByRole('button', { name: translate('voice.processingConsent.accept') }));
    await act(async () => starting);
    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.session.state).toBe('recording');
    expect(legacyRecovery).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalledWith('private://background-handoff');
  } finally {
    unmount();
    voiceAnalyzerService.metadata.kind = priorKind;
    voiceAnalyzerService.queueBatch = priorQueue;
    voiceAnalyzerService.runBatch = priorRun;
    voiceAnalyzerService.recoverPending = priorRecovery;
  }
});

it('starts v3 recording while legacy startup recovery remains unresolved', async () => {
  useAppShellStore.setState({ session: authenticatedSession });
  const priorQueue = voiceAnalyzerService.queueBatch;
  const priorRecovery = voiceAnalyzerService.recoverPending;
  voiceAnalyzerService.queueBatch = jest.fn();
  const recovery = jest.fn(() => new Promise<null>(() => undefined));
  voiceAnalyzerService.recoverPending = recovery;
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const nativeStart = jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({
      id: 'independent-v3',
      startedAt: Date.now()
    });
  jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    await waitFor(() => expect(recovery).toHaveBeenCalledTimes(1));
    await act(async () => result.current.start());
    expect(nativeStart).toHaveBeenCalledTimes(1);
    expect(result.current.session.state).toBe('recording');
  } finally {
    unmount();
    voiceAnalyzerService.queueBatch = priorQueue;
    voiceAnalyzerService.recoverPending = priorRecovery;
  }
});

it('still recovers an upgraded legacy operation when batch capture is available', async () => {
  useAppShellStore.setState({ session: authenticatedSession });
  const priorQueue = voiceAnalyzerService.queueBatch;
  const priorRecovery = voiceAnalyzerService.recoverPending;
  voiceAnalyzerService.queueBatch = jest.fn();
  voiceAnalyzerService.recoverPending = jest.fn().mockResolvedValue({
    saved: {
      transactionIds: ['legacy-receipt'],
      affectedScopes: ['transactions.list']
    }
  });
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    await waitFor(() => expect(result.current.session.state).toBe('saved'));
    expect(voiceAnalyzerService.recoverPending).toHaveBeenCalled();
  } finally {
    unmount();
    voiceAnalyzerService.queueBatch = priorQueue;
    voiceAnalyzerService.recoverPending = priorRecovery;
  }
});

afterEach(() => {
  jest.restoreAllMocks();
  mockCreateFromSource.mockReset();
  useVoiceCaptureStore.getState().reset();
  useAppShellStore.getState().reset();
  usePreferenceStore.setState({ locale: 'ar', direction: 'rtl' });
});

it('moves deterministic capture output into transcript then review without saving', async () => {
  const service = createMockVoiceAnalyzerService();
  const store = useVoiceCaptureStore.getState();
  store.reset();
  const transcript = await service.transcribe('private://audio', 'clear_en');
  store.setTranscript(transcript);
  store.transition('transcript_review');
  const group = await service.analyze({
    transcript,
    scenario: 'clear_en',
    sessionId: store.id,
    recordedAt: Date.now(),
    timezoneOffsetMinutes: 0
  });
  store.setGroup(group);
  store.transition('proposal_review');
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'proposal_review',
    transcript: expect.objectContaining({ text: expect.any(String) })
  });
});

it('emits central voice outcome notifications once without raw transcript content', async () => {
  const notifications: NotificationSourceEvent[] = [];
  mockCreateFromSource.mockImplementation(
    async (event: NotificationSourceEvent) => {
      notifications.push(event);
      return { id: `notification-${event.eventKey}`, ...event };
    }
  );
  const finance = jest
    .spyOn(coreFinanceService, 'createTransactionsAtomically')
    .mockResolvedValue({
      value: [],
      affectedScopes: ['transactions.list']
    } as never);
  const { result, unmount } = renderVoiceHook();

  let confirmedText = '';
  act(() => {
    confirmedText = seedVoiceSession('clear_en');
  });
  await act(async () => result.current.save());
  await act(async () => result.current.save());

  act(() => {
    seedVoiceSession('low_confidence');
  });
  await act(async () => result.current.save());

  act(() => {
    seedVoiceSession('clear_en', duplicateGroup);
  });
  await act(async () => result.current.save());

  act(() => {
    seedVoiceSession('obligation');
  });
  await act(async () => result.current.save());

  act(() => {
    seedVoiceSession('obligation', confirmedObligationGroup);
  });
  await act(async () => result.current.save());

  act(() => {
    seedVoiceSession('clear_en');
  });
  finance.mockRejectedValueOnce(new Error('offline'));
  await act(async () => result.current.save());

  expect(notifications.map((event) => event.eventKey)).toEqual([
    'voice:group-voice-test-clear_en:saved',
    'voice:group-voice-test-low_confidence:review-required',
    'voice:group-voice-test-clear_en:duplicate',
    'voice:group-voice-test-obligation:saved',
    'voice:group-voice-test-obligation:obligation-link',
    'voice:group-voice-test-clear_en:failed'
  ]);
  expect(JSON.stringify(notifications)).not.toContain(confirmedText);
  expect(
    notifications.filter(
      (event) => event.eventKey === 'voice:group-voice-test-clear_en:saved'
    )
  ).toHaveLength(1);
  unmount();
});

it('keeps owner save truth when notification emission fails and retries review notifications', async () => {
  const notifications: NotificationSourceEvent[] = [];
  mockCreateFromSource
    .mockRejectedValueOnce(new Error('notification offline'))
    .mockImplementation(async (event: NotificationSourceEvent) => {
      notifications.push(event);
      return { id: `notification-${event.eventKey}`, ...event };
    });
  const finance = jest
    .spyOn(coreFinanceService, 'createTransactionsAtomically')
    .mockResolvedValue({ value: [], affectedScopes: [] } as never);
  const { result, unmount } = renderVoiceHook();

  act(() => {
    seedVoiceSession('clear_en');
  });
  await act(async () => result.current.save());
  expect(useVoiceCaptureStore.getState().state).toBe('saved');
  expect(finance).toHaveBeenCalledTimes(1);
  expect(notifications.map((event) => event.eventKey)).toEqual([
    'voice:group-voice-test-clear_en:saved'
  ]);

  notifications.length = 0;
  mockCreateFromSource.mockRejectedValueOnce(new Error('notification offline'));

  act(() => {
    seedVoiceSession('low_confidence');
  });
  await act(async () => result.current.save());
  await act(async () => result.current.save());

  expect(notifications.map((event) => event.eventKey)).toEqual([
    'voice:group-voice-test-low_confidence:review-required'
  ]);
  unmount();
});

it('prevents duplicate atomic saves while confirmation is in flight', async () => {
  let resolveSave!: (value: unknown) => void;
  const finance = jest
    .spyOn(coreFinanceService, 'createTransactionsAtomically')
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }) as never
    );
  mockCreateFromSource.mockResolvedValue({ id: 'notification' });
  const { result, unmount } = renderVoiceHook();

  act(() => {
    seedVoiceSession('clear_en');
  });
  let first!: Promise<void>;
  let second!: Promise<void>;
  act(() => {
    first = result.current.save();
    second = result.current.save();
  });

  expect(finance).toHaveBeenCalledTimes(1);
  resolveSave({ value: [], affectedScopes: [] });
  await act(async () => Promise.all([first, second]));
  unmount();
});

it('starts the recorder only once when the voice action is tapped rapidly', async () => {
  let resolveStart!: (value: { id: string; startedAt: number }) => void;
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const start = jest.spyOn(voiceRecorderService, 'start').mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveStart = resolve;
      })
  );
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));

  let first!: Promise<void>;
  let second!: Promise<void>;
  act(() => {
    first = result.current.start();
    second = result.current.start();
  });

  await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  resolveStart({ id: 'recording-rapid-start', startedAt: Date.now() });
  await act(async () => Promise.all([first, second]));
  unmount();
});

it('keeps denied permission safe without starting or automatically looping requests', async () => {
  jest.spyOn(voiceRecorderService, 'getPermission').mockResolvedValue('denied');
  const request = jest
    .spyOn(voiceRecorderService, 'requestPermission')
    .mockResolvedValue('denied');
  const start = jest.spyOn(voiceRecorderService, 'start');
  const { result, unmount } = renderVoiceHook();
  await waitFor(() =>
    expect(result.current.session.state).toBe('permission_required')
  );

  await act(async () => result.current.requestPermission());

  expect(request).toHaveBeenCalledTimes(1);
  expect(start).not.toHaveBeenCalled();
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'failed',
    errorCode: 'permission_denied'
  });
  unmount();
});

it.each(['startup', 'transcription', 'cancellation'] as const)(
  'allows a fresh recording after %s fails or interrupts a started capture',
  async (failure) => {
    jest
      .spyOn(voiceRecorderService, 'getPermission')
      .mockResolvedValue('granted');
    jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
    jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
    jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
      uri: 'private://voice-retry',
      durationMs: 3000,
      contentType: 'audio/m4a',
      recordedAt: Date.now()
    });
    jest
      .spyOn(voiceAnalyzerService, 'transcribe')
      .mockRejectedValue(new Error('upload failed'));
    const confirm = jest.spyOn(voiceAnalyzerService, 'confirm');
    const start = jest.spyOn(voiceRecorderService, 'start').mockResolvedValue({
      id: 'recording-retry',
      startedAt: Date.now()
    });
    if (failure === 'startup')
      start.mockRejectedValueOnce(new Error('recorder unavailable'));
    const { result, unmount } = renderVoiceHook();
    await waitFor(() => expect(result.current.session.state).toBe('ready'));

    await act(async () => result.current.start());
    if (failure === 'transcription')
      await act(async () => result.current.stop());
    if (failure === 'cancellation')
      await act(async () =>
        result.current.cancelRecording('recording_interrupted')
      );
    expect(result.current.session.state).toBe('failed');

    await act(async () => result.current.reRecord());

    expect(start).toHaveBeenCalledTimes(2);
    expect(result.current.session).toMatchObject({
      state: 'recording',
      recordingId: 'recording-retry',
      errorCode: null
    });
    expect(confirm).not.toHaveBeenCalled();
    unmount();
  }
);

it('stops the recorder only once when the stop control is tapped rapidly', async () => {
  let resolveStop!: (
    value: Awaited<ReturnType<typeof voiceRecorderService.stop>>
  ) => void;
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const stop = jest.spyOn(voiceRecorderService, 'stop').mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveStop = resolve;
      })
  );
  jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  jest
    .spyOn(voiceAnalyzerService, 'transcribe')
    .mockRejectedValue(new Error('analysis unavailable'));
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() => {
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-rapid-stop',
      startedAt: Date.now(),
      timezoneOffsetMinutes: 0,
      state: 'recording'
    });
  });
  await waitFor(() => expect(result.current.session.state).toBe('recording'));

  let first!: Promise<void>;
  let second!: Promise<void>;
  act(() => {
    first = result.current.stop();
    second = result.current.stop();
  });

  expect(stop).toHaveBeenCalledTimes(1);
  resolveStop({
    uri: 'private://voice-rapid-stop',
    durationMs: 3000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  await act(async () => Promise.all([first, second]));
  unmount();
});

it.each(['stop', 'cancel'] as const)(
  'bounds hung capture cleanup during %s and keeps another recording possible',
  async (operation) => {
    jest.useFakeTimers();
    const priorQueue = voiceAnalyzerService.queueBatch;
    const priorRun = voiceAnalyzerService.runBatch;
    if (operation === 'stop') {
      voiceAnalyzerService.queueBatch = jest
        .fn()
        .mockRejectedValue(new Error('journal write failed'));
      voiceAnalyzerService.runBatch = jest.fn();
    }
    jest
      .spyOn(voiceRecorderService, 'getPermission')
      .mockResolvedValue('granted');
    jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
    jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
      uri: 'private://hung-' + operation,
      durationMs: 3000,
      contentType: 'audio/m4a',
      recordedAt: Date.now()
    });
    const remove = jest
      .spyOn(voiceRecorderService, 'remove')
      .mockReturnValue(new Promise<void>(() => {}));
    jest
      .spyOn(voiceAnalyzerService, 'transcribe')
      .mockRejectedValue(new Error('analysis unavailable'));
    const start = jest
      .spyOn(voiceRecorderService, 'start')
      .mockResolvedValue({ id: 'next-recording', startedAt: Date.now() });
    const { result, unmount } = renderVoiceHook();
    try {
      await act(async () => {});
      act(() =>
        useVoiceCaptureStore.getState().patch({
          recordingId: 'hung-recording',
          state: operation === 'stop' ? 'recording' : 'failed',
          audioReference:
            operation === 'cancel' ? 'private://hung-cancel' : null
        })
      );
      let settled = false;
      act(() => {
        void (
          operation === 'stop' ? result.current.stop() : result.current.cancel()
        ).then(() => {
          settled = true;
        });
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10001);
      });
      expect(remove).toHaveBeenCalled();
      expect(settled).toBe(true);
      let cancelling!: Promise<void>;
      act(() => {
        cancelling = result.current.cancel();
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10001);
        await cancelling;
      });
      remove.mockResolvedValue();
      await act(async () => result.current.start());
      expect(start).toHaveBeenCalledTimes(1);
      expect(result.current.session.state).toBe('recording');
      await act(async () => result.current.stop());
      expect(voiceRecorderService.stop).toHaveBeenCalledTimes(
        operation === 'stop' ? 2 : 1
      );
    } finally {
      unmount();
      voiceAnalyzerService.queueBatch = priorQueue;
      voiceAnalyzerService.runBatch = priorRun;
      jest.useRealTimers();
    }
  }
);

it('retains a failed cleanup reference for retry without stranding stop state', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://voice-cleanup-retry',
    durationMs: 3000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  const remove = jest
    .spyOn(voiceRecorderService, 'remove')
    .mockRejectedValueOnce(new Error('delete failed'))
    .mockResolvedValue();
  jest
    .spyOn(voiceAnalyzerService, 'transcribe')
    .mockRejectedValue(new Error('analysis unavailable'));
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() => {
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-cleanup-retry',
      state: 'recording'
    });
  });

  await act(async () => {
    await result.current.stop();
  });
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    audioReference: 'private://voice-cleanup-retry',
    recordingId: null
  });

  await act(async () => result.current.cancel());
  expect(remove).toHaveBeenCalledTimes(2);
  expect(useVoiceCaptureStore.getState().audioReference).toBeNull();
  unmount();
});

it('dismisses a failed capture even when temporary audio cleanup fails', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest
    .spyOn(voiceRecorderService, 'remove')
    .mockRejectedValue(new Error('delete failed'));
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() => {
    useVoiceCaptureStore.getState().patch({
      audioReference: 'private://voice-delete-failed',
      errorCode: 'no_speech',
      state: 'failed'
    });
  });

  await act(async () => result.current.cancel());

  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'ready',
    audioReference: null,
    transcript: null,
    group: null,
    errorCode: null
  });
  unmount();
});

it('clears a failed capture and immediately starts a fresh recording', async () => {
  jest.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-180);
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const cancel = jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const remove = jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  const start = jest.spyOn(voiceRecorderService, 'start').mockResolvedValue({
    id: 'recording-fresh',
    startedAt: Date.now()
  });
  const stop = jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://voice-fresh',
    durationMs: 3000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  let resolveTranscript!: (value: ReturnType<typeof fixtureTranscript>) => void;
  const transcribe = jest
    .spyOn(voiceAnalyzerService, 'transcribe')
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTranscript = resolve;
        })
    );
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() => {
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-previous',
      audioReference: 'private://voice-previous',
      durationMs: 3_000,
      transcript: fixtureTranscript('no_speech'),
      errorCode: 'no_speech',
      state: 'failed'
    });
  });

  await act(async () => result.current.reRecord());

  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'recording',
    recordingId: 'recording-fresh',
    audioReference: null,
    durationMs: 0,
    transcript: null,
    group: null,
    errorCode: null
  });
  expect(cancel).toHaveBeenCalledWith('recording-previous');
  expect(remove).toHaveBeenCalledWith('private://voice-previous');
  expect(start).toHaveBeenCalledTimes(1);

  let processing!: Promise<void>;
  act(() => {
    processing = result.current.stop();
  });
  await waitFor(() =>
    expect(result.current.session.state).toBe('transcribing')
  );
  expect(stop).toHaveBeenCalledWith('recording-fresh');
  expect(transcribe).toHaveBeenCalledWith(
    'private://voice-fresh',
    'empty',
    expect.any(Number),
    'ar',
    expect.objectContaining({
      contentType: 'audio/m4a',
      timezoneOffsetMinutes: -180
    })
  );
  expect(transcribe).not.toHaveBeenCalledWith(
    'private://voice-previous',
    expect.anything(),
    expect.anything(),
    expect.anything()
  );
  resolveTranscript(fixtureTranscript('no_speech'));
  await act(async () => processing);
  unmount();
});

it('does not start re-recording when microphone permission is denied', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValueOnce('granted')
    .mockResolvedValueOnce('denied');
  jest
    .spyOn(voiceRecorderService, 'requestPermission')
    .mockResolvedValue('denied');
  const start = jest.spyOn(voiceRecorderService, 'start').mockResolvedValue({
    id: 'must-not-start',
    startedAt: Date.now()
  });
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() =>
    useVoiceCaptureStore.getState().patch({
      permission: 'granted',
      state: 'failed',
      errorCode: 'no_speech'
    })
  );

  await act(async () => result.current.reRecord());

  expect(start).not.toHaveBeenCalled();
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    permission: 'denied',
    state: 'failed',
    errorCode: 'permission_denied'
  });
  unmount();
});

it('starts only one recorder when Re-record is tapped twice during cleanup', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  let releaseCleanup!: () => void;
  const remove = jest.spyOn(voiceRecorderService, 'remove').mockImplementation(
    () =>
      new Promise((resolve) => {
        releaseCleanup = resolve;
      })
  );
  const start = jest.spyOn(voiceRecorderService, 'start').mockResolvedValue({
    id: 'recording-single',
    startedAt: Date.now()
  });
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() =>
    useVoiceCaptureStore.getState().patch({
      permission: 'granted',
      audioReference: 'private://voice-previous',
      state: 'failed',
      errorCode: 'no_speech'
    })
  );

  let first!: Promise<void>;
  let second!: Promise<void>;
  act(() => {
    first = result.current.reRecord();
    second = result.current.reRecord();
  });
  expect(start).not.toHaveBeenCalled();
  await waitFor(() => expect(remove).toHaveBeenCalled());
  releaseCleanup();
  await act(async () => Promise.all([first, second]));

  expect(start).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'recording',
    recordingId: 'recording-single'
  });
  unmount();
});

it('cancels an active recording when its inline capture owner unmounts', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const cancel = jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { unmount } = renderVoiceHook();
  await waitFor(() =>
    expect(useVoiceCaptureStore.getState().state).toBe('ready')
  );
  act(() => {
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-unmount',
      state: 'recording'
    });
  });

  unmount();

  expect(cancel).toHaveBeenCalled();
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    recordingId: null,
    state: 'ready'
  });
});

it('releases a recording that finishes starting after the capture owner unmounts', async () => {
  let resolveStart!: (value: { id: string; startedAt: number }) => void;
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'start').mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveStart = resolve;
      })
  );
  const cancel = jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));

  let start!: Promise<void>;
  act(() => {
    start = result.current.start();
  });
  unmount();
  if (resolveStart)
    resolveStart({ id: 'recording-late-start', startedAt: Date.now() });
  await start;

  expect(cancel).toHaveBeenCalled();
  expect(useVoiceCaptureStore.getState().state).not.toBe('recording');
});

it.each(['denied', 'permanently_denied', 'granted'] as const)(
  'preserves the %s permission result across the Android permission Activity',
  async (permission) => {
    let changed!: (state: AppStateStatus) => void;
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        changed = listener;
        return { remove: jest.fn() };
      });
    jest
      .spyOn(voiceRecorderService, 'getPermission')
      .mockResolvedValue('denied');
    let resolvePermission!: (value: typeof permission) => void;
    jest.spyOn(voiceRecorderService, 'requestPermission').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePermission = resolve;
        })
    );
    const start = jest
      .spyOn(voiceRecorderService, 'start')
      .mockResolvedValue({ id: 'permission-capture', startedAt: Date.now() });
    const cancel = jest
      .spyOn(voiceRecorderService, 'cancel')
      .mockResolvedValue();
    const { result, unmount } = renderVoiceHook('on-demand');
    let starting!: Promise<void>;
    try {
      act(() => {
        starting = result.current.start();
      });
      await waitFor(() =>
        expect(result.current.session.state).toBe('requesting_permission')
      );
      act(() => changed('background'));
      act(() => changed('active'));
      await act(async () => {
        resolvePermission(permission);
        await starting;
      });
      expect(cancel).not.toHaveBeenCalled();
      if (permission === 'granted') {
        expect(start).toHaveBeenCalledTimes(1);
        expect(result.current.session.state).toBe('recording');
      } else {
        expect(start).not.toHaveBeenCalled();
        expect(result.current.session).toMatchObject({
          state: 'failed',
          errorCode:
            permission === 'denied'
              ? 'permission_denied'
              : 'permission_permanent'
        });
      }
    } finally {
      unmount();
    }
  }
);

it.each(['denied', 'permanently_denied'] as const)(
  'keeps the %s error visible when the permission result precedes Activity resume',
  async (permission) => {
    let changed!: (state: AppStateStatus) => void;
    jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        changed = listener;
        return { remove: jest.fn() };
      });
    jest
      .spyOn(voiceRecorderService, 'getPermission')
      .mockResolvedValue(permission);
    let resolvePermission!: (value: typeof permission) => void;
    jest.spyOn(voiceRecorderService, 'requestPermission').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePermission = resolve;
        })
    );
    const start = jest.spyOn(voiceRecorderService, 'start');
    const { result, unmount } = renderVoiceHook('on-demand');
    let starting!: Promise<void>;
    try {
      act(() => {
        starting = result.current.start();
      });
      await waitFor(() =>
        expect(result.current.session.state).toBe('requesting_permission')
      );
      act(() => changed('background'));
      await act(async () => {
        resolvePermission(permission);
        await starting;
      });
      await act(async () => changed('active'));
      expect(start).not.toHaveBeenCalled();
      expect(result.current.session).toMatchObject({
        state: 'failed',
        errorCode:
          permission === 'denied' ? 'permission_denied' : 'permission_permanent'
      });
    } finally {
      unmount();
    }
  }
);

it('waits for foreground when permission resolves before the Android Activity resumes', async () => {
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    });
  jest.spyOn(voiceRecorderService, 'getPermission').mockResolvedValue('denied');
  let grant!: () => void;
  jest.spyOn(voiceRecorderService, 'requestPermission').mockImplementation(
    () =>
      new Promise((resolve) => {
        grant = () => resolve('granted');
      })
  );
  const start = jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({ id: 'foreground-permission', startedAt: Date.now() });
  const { result, unmount } = renderVoiceHook('on-demand');
  let starting!: Promise<void>;
  try {
    act(() => {
      starting = result.current.start();
    });
    await waitFor(() =>
      expect(result.current.session.state).toBe('requesting_permission')
    );
    act(() => listeners.forEach((listener) => listener('background')));
    await act(async () => grant());
    expect(start).not.toHaveBeenCalled();
    await act(async () => {
      listeners.forEach((listener) => listener('active'));
      await starting;
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(result.current.session.state).toBe('recording');
  } finally {
    unmount();
  }
});

it('releases a granted permission start if the app stays backgrounded', async () => {
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      listeners.push(listener);
      return { remove: jest.fn() };
    });
  jest.spyOn(voiceRecorderService, 'getPermission').mockResolvedValue('denied');
  let grant!: () => void;
  jest.spyOn(voiceRecorderService, 'requestPermission').mockImplementation(
    () =>
      new Promise((resolve) => {
        grant = () => resolve('granted');
      })
  );
  const start = jest.spyOn(voiceRecorderService, 'start');
  const { result, unmount } = renderVoiceHook('on-demand');
  let starting!: Promise<void>;
  try {
    act(() => {
      starting = result.current.start();
    });
    await waitFor(() =>
      expect(result.current.session.state).toBe('requesting_permission')
    );
    act(() => listeners.forEach((listener) => listener('background')));
    jest.useFakeTimers();
    await act(async () => grant());
    await act(async () => {
      jest.advanceTimersByTime(5000);
      await starting;
    });
    expect(start).not.toHaveBeenCalled();
    expect(result.current.session).toMatchObject({
      state: 'ready',
      permission: 'granted'
    });
    act(() => listeners.forEach((listener) => listener('active')));
    expect(start).not.toHaveBeenCalled();
  } finally {
    unmount();
    jest.useRealTimers();
  }
});

it('cancels recording and reports interruption when the app backgrounds', async () => {
  let onAppStateChange: ((state: AppStateStatus) => void) | undefined;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      onAppStateChange = listener;
      return { remove: jest.fn() } as never;
    });
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const cancel = jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { unmount } = renderVoiceHook();
  await waitFor(() =>
    expect(useVoiceCaptureStore.getState().state).toBe('ready')
  );
  act(() => {
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-background',
      state: 'recording'
    });
    onAppStateChange?.('background');
  });

  await waitFor(() =>
    expect(useVoiceCaptureStore.getState()).toMatchObject({
      recordingId: null,
      state: 'failed',
      errorCode: 'recording_interrupted'
    })
  );
  expect(cancel).toHaveBeenCalledWith('recording-background');
  unmount();
});

it('keeps recording through a transient inactive state after permission closes', async () => {
  let onAppStateChange: ((state: AppStateStatus) => void) | undefined;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      onAppStateChange = listener;
      return { remove: jest.fn() } as never;
    });
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const cancel = jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { unmount } = renderVoiceHook();
  await waitFor(() =>
    expect(useVoiceCaptureStore.getState().state).toBe('ready')
  );
  act(() => {
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-permission-transition',
      state: 'recording'
    });
    onAppStateChange?.('inactive');
  });

  expect(cancel).not.toHaveBeenCalled();
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    recordingId: 'recording-permission-transition',
    state: 'recording'
  });
  unmount();
});

it.each([
  ['clear_en', 'expense', 8_000],
  ['income', 'income', 700_000]
] as const)(
  'keeps one %s transaction in review until the user confirms it',
  async (scenario, type, amountMinor) => {
    mockCreateFromSource.mockResolvedValue({ id: 'notification' });
    const recordedAt = Date.UTC(2026, 7, 18, 12);
    const transcript = fixtureTranscript(scenario, recordedAt);
    const group = fixtureProposalGroup({
      scenario,
      sessionId: useVoiceCaptureStore.getState().id,
      recordedAt,
      timezoneOffsetMinutes: 0
    });
    jest
      .spyOn(voiceRecorderService, 'getPermission')
      .mockResolvedValue('granted');
    jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
      uri: 'private://voice-audio',
      durationMs: 3000,
      contentType: 'audio/m4a',
      recordedAt: Date.now()
    });
    jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
    jest
      .spyOn(voiceAnalyzerService, 'transcribe')
      .mockResolvedValue(transcript);
    jest.spyOn(voiceAnalyzerService, 'analyze').mockResolvedValue(group);
    const finance = jest
      .spyOn(coreFinanceService, 'createTransactionsAtomically')
      .mockResolvedValue({
        value: [],
        affectedScopes: ['home.summary', 'transactions.list']
      } as never);
    const { result, unmount } = renderVoiceHook();
    await waitFor(() => expect(result.current.session.state).toBe('ready'));

    act(() => {
      useVoiceCaptureStore.getState().patch({
        recordingId: 'recording-1',
        startedAt: recordedAt,
        timezoneOffsetMinutes: 0,
        scenario,
        state: 'recording'
      });
    });
    await act(async () => result.current.stop());

    expect(voiceAnalyzerService.transcribe).toHaveBeenCalledWith(
      'private://voice-audio',
      scenario,
      3000,
      'ar',
      expect.objectContaining({ contentType: 'audio/m4a' })
    );

    expect(useVoiceCaptureStore.getState()).toMatchObject({
      state: 'proposal_review',
      group: {
        proposals: [expect.objectContaining({ amountMinor, type })]
      }
    });
    expect(finance).not.toHaveBeenCalled();
    unmount();
  }
);

it('sends the English app locale independently of the fixture scenario', async () => {
  usePreferenceStore.setState({ locale: 'en', direction: 'ltr' });
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://voice-en',
    durationMs: 3000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  const transcribe = jest
    .spyOn(voiceAnalyzerService, 'transcribe')
    .mockRejectedValue(new Error('stop after locale assertion'));
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() =>
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-en',
      startedAt: Date.now(),
      timezoneOffsetMinutes: 0,
      state: 'recording',
      scenario: 'clear_ar'
    })
  );
  await act(async () => result.current.stop());

  expect(transcribe).toHaveBeenCalledWith(
    'private://voice-en',
    'clear_ar',
    3000,
    'en',
    expect.objectContaining({ contentType: 'audio/m4a' })
  );
  unmount();
});

it('expires the app session when Voice authentication expires', async () => {
  useAppShellStore.setState({
    session: {
      status: 'authenticated',
      userId: 'user-live',
      method: 'google',
      issuedAt: 1,
      expiresAt: Date.now() + 60_000,
      restoration: 'restored'
    }
  });
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://voice-expired',
    durationMs: 3000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  jest
    .spyOn(voiceAnalyzerService, 'transcribe')
    .mockRejectedValue(new VoiceCaptureError('session_expired'));
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  act(() =>
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-expired',
      startedAt: Date.now(),
      timezoneOffsetMinutes: 0,
      state: 'recording'
    })
  );
  await act(async () => result.current.stop());

  await waitFor(() =>
    expect(useAppShellStore.getState().session?.status).toBe('expired')
  );
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    errorCode: null,
    transcript: null,
    group: null,
    recordingId: null
  });
  unmount();
});

it('keeps every transaction from one recording separate in review', async () => {
  mockCreateFromSource.mockResolvedValue({ id: 'notification' });
  const recordedAt = Date.UTC(2026, 7, 18, 12);
  const transcript = fixtureTranscript('multiple', recordedAt);
  const analyzedGroup = fixtureProposalGroup({
    scenario: 'multiple',
    sessionId: useVoiceCaptureStore.getState().id,
    recordedAt,
    timezoneOffsetMinutes: 0
  });
  const reviewProposal = {
    ...analyzedGroup.proposals[1],
    assessments: [assessment('amount', 65)]
  };
  const group = {
    ...analyzedGroup,
    proposals: [
      analyzedGroup.proposals[0],
      reviewProposal,
      analyzedGroup.proposals[2]
    ]
  };
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'stop').mockResolvedValue({
    uri: 'private://voice-audio',
    durationMs: 3000,
    contentType: 'audio/m4a',
    recordedAt: Date.now()
  });
  jest.spyOn(voiceRecorderService, 'remove').mockResolvedValue();
  jest.spyOn(voiceAnalyzerService, 'transcribe').mockResolvedValue(transcript);
  jest.spyOn(voiceAnalyzerService, 'analyze').mockResolvedValue(group);
  const finance = jest
    .spyOn(coreFinanceService, 'createTransactionsAtomically')
    .mockResolvedValue({
      value: [],
      affectedScopes: ['home.summary']
    } as never);
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));

  act(() => {
    useVoiceCaptureStore.getState().patch({
      recordingId: 'recording-multiple',
      startedAt: recordedAt,
      timezoneOffsetMinutes: 0,
      state: 'recording'
    });
  });
  await act(async () => result.current.stop());

  expect(finance).not.toHaveBeenCalled();
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'proposal_review',
    group: {
      proposals: [
        expect.objectContaining({ id: analyzedGroup.proposals[0].id }),
        expect.objectContaining({ id: reviewProposal.id }),
        expect.objectContaining({ id: analyzedGroup.proposals[2].id })
      ]
    }
  });
  unmount();
});

it('preserves an analyzed proposal when the review route mounts', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  act(() => {
    seedVoiceSession('clear_en');
  });

  const { unmount } = renderVoiceHook();

  await waitFor(() =>
    expect(useVoiceCaptureStore.getState().permission).toBe('granted')
  );
  expect(useVoiceCaptureStore.getState().state).toBe('proposal_review');
  expect(useVoiceCaptureStore.getState().group).not.toBeNull();
  unmount();
});

it('preserves an analyzed proposal when permission refresh fails', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockRejectedValue(new Error('permission service unavailable'));
  act(() => {
    seedVoiceSession('clear_en');
  });

  const { unmount } = renderVoiceHook();

  await waitFor(() =>
    expect(voiceRecorderService.getPermission).toHaveBeenCalled()
  );
  await act(async () => Promise.resolve());
  expect(useVoiceCaptureStore.getState().state).toBe('proposal_review');
  expect(useVoiceCaptureStore.getState().group).not.toBeNull();
  unmount();
});

it('refreshes a blocked microphone permission after returning from settings', async () => {
  let onAppStateChange: ((state: AppStateStatus) => void) | undefined;
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_type, listener) => {
      onAppStateChange = listener;
      return { remove: jest.fn() } as never;
    });
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValueOnce('permanently_denied')
    .mockResolvedValueOnce('granted');

  const { unmount } = renderVoiceHook();
  await waitFor(() =>
    expect(useVoiceCaptureStore.getState().permission).toBe(
      'permanently_denied'
    )
  );
  await act(async () => onAppStateChange?.('active'));

  await waitFor(() =>
    expect(useVoiceCaptureStore.getState()).toMatchObject({
      permission: 'granted',
      state: 'ready'
    })
  );
  unmount();
});

function renderVoiceHook(
  permissionSync: 'on-mount' | 'on-demand' = 'on-mount'
) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false }
    }
  });
  return {
    ...renderHook(() => useVoiceCapture({ permissionSync }), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>
          <VoiceCaptureProvider>{children}</VoiceCaptureProvider>
        </QueryClientProvider>
      )
    }),
    client
  };
}

it('resumes a backgrounded startup check without initiating an audio upload', async () => {
  useAppShellStore.setState({ session: authenticatedSession });
  const previousRecovery = voiceAnalyzerService.recoverPending;
  const previousPause = voiceAnalyzerService.pausePending;
  const previousKind = voiceAnalyzerService.metadata.kind;
  let rejectInterrupted!: (error: Error) => void;
  const recover = jest.fn()
    .mockImplementationOnce(() => new Promise((_resolve, reject) => {
      rejectInterrupted = reject;
    }))
    .mockRejectedValueOnce(new VoiceCaptureError('pending_audio'));
  const pause = jest.fn();
  voiceAnalyzerService.recoverPending = recover;
  voiceAnalyzerService.pausePending = pause;
  voiceAnalyzerService.metadata.kind = 'live';
  let change!: (state: AppStateStatus) => void;
  const listener = jest.spyOn(AppState, 'addEventListener')
    .mockImplementation((_event, callback) => {
      change = callback;
      return { remove: jest.fn() };
    });
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    await waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
    act(() => change('background'));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(recover).toHaveBeenCalledTimes(1);
    await act(async () => change('active'));
    expect(recover.mock.calls).toEqual([[], []]);
    expect(result.current.session.errorCode).toBe('pending_audio');
    await act(async () => rejectInterrupted(new VoiceCaptureError('operation_cancelled')));
    expect(result.current.session.errorCode).toBe('pending_audio');
  } finally {
    unmount();
    listener.mockRestore();
    voiceAnalyzerService.recoverPending = previousRecovery;
    voiceAnalyzerService.pausePending = previousPause;
    voiceAnalyzerService.metadata.kind = previousKind;
  }
});

it('returns to idle when passive startup recovery is interrupted twice', async () => {
  useAppShellStore.setState({ session: authenticatedSession });
  const previousRecovery = voiceAnalyzerService.recoverPending;
  const recover = jest.fn().mockRejectedValue(new VoiceCaptureError('operation_cancelled'));
  voiceAnalyzerService.recoverPending = recover;
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    await waitFor(() => expect(recover.mock.calls).toEqual([[], []]));
    await waitFor(() =>
      expect(['idle', 'ready', 'permission_required']).toContain(result.current.session.state)
    );
    expect(result.current.session.errorCode).toBeNull();
  } finally {
    unmount();
    voiceAnalyzerService.recoverPending = previousRecovery;
  }
});

it('recovers the authenticated operation from idle Home before allowing another recorder', async () => {
  useAppShellStore.setState({ session: authenticatedSession });
  const previousRecovery = voiceAnalyzerService.recoverPending;
  let release!: (value: null) => void;
  const recover = jest.fn(
    () =>
      new Promise<null>((resolve) => {
        release = resolve;
      })
  );
  voiceAnalyzerService.recoverPending = recover;
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  const nativeStart = jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({ id: 'after-recovery', startedAt: Date.now() });
  const { result, unmount } = renderVoiceHook('on-demand');
  try {
    await waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
    let starting!: Promise<void>;
    act(() => {
      starting = result.current.start();
    });
    expect(nativeStart).not.toHaveBeenCalled();
    release(null);
    await act(async () => starting);
    expect(nativeStart).toHaveBeenCalledTimes(1);
  } finally {
    unmount();
    voiceAnalyzerService.recoverPending = previousRecovery;
  }
});

it('conceals the old owner review immediately when authenticated identity changes', async () => {
  useAppShellStore.setState({ session: authenticatedSession });
  jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { unmount } = renderVoiceHook('on-demand');
  act(() => seedVoiceSession('clear_en'));
  expect(useVoiceCaptureStore.getState().group).not.toBeNull();
  act(() =>
    useAppShellStore.setState({
      session: { ...authenticatedSession, userId: 'another-owner' }
    })
  );
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'idle',
    group: null,
    transcript: null,
    audioReference: null
  });
  act(() => seedVoiceSession('clear_en'));
  act(() =>
    useAppShellStore.setState({
      session: {
        ...authenticatedSession,
        userId: 'another-owner',
        status: 'expired'
      }
    })
  );
  expect(useVoiceCaptureStore.getState()).toMatchObject({
    state: 'idle',
    group: null,
    transcript: null
  });
  unmount();
});

it('fences a Start completing after cancellation', async () => {
  let resolveStart!: (value: { id: string; startedAt: number }) => void;
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest.spyOn(voiceRecorderService, 'start').mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveStart = resolve;
      })
  );
  const cancel = jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  let starting!: Promise<void>;
  act(() => {
    starting = result.current.start();
  });
  await waitFor(() => expect(resolveStart).toBeDefined());
  await act(async () => result.current.cancel());
  resolveStart({ id: 'late-recording', startedAt: Date.now() });
  await act(async () => starting);
  expect(result.current.session.state).not.toBe('recording');
  expect(cancel).toHaveBeenCalled();
  unmount();
});

it('releases the microphone before attempting server cancellation even when the server is offline', async () => {
  jest
    .spyOn(voiceRecorderService, 'getPermission')
    .mockResolvedValue('granted');
  jest
    .spyOn(voiceRecorderService, 'start')
    .mockResolvedValue({ id: 'new-recording', startedAt: Date.now() });
  const cancel = jest.spyOn(voiceRecorderService, 'cancel').mockResolvedValue();
  const previousDiscard = voiceAnalyzerService.discardPending;
  const discard = jest.fn().mockRejectedValue(new VoiceCaptureError('offline'));
  voiceAnalyzerService.discardPending = discard;
  const { result, unmount } = renderVoiceHook();
  await waitFor(() => expect(result.current.session.state).toBe('ready'));
  await act(async () => result.current.start());
  await act(async () => result.current.cancel());
  expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
    discard.mock.invocationCallOrder[0]!
  );
  expect(result.current.session).toMatchObject({
    state: 'failed',
    recordingId: null
  });
  unmount();
  voiceAnalyzerService.discardPending = previousDiscard;
});

function seedVoiceSession(
  scenario: VoiceScenario,
  transform: (group: VoiceProposalGroup) => VoiceProposalGroup = (group) =>
    group
) {
  const store = useVoiceCaptureStore.getState();
  const recordedAt = Date.UTC(2026, 7, 8, 12);
  const transcript = fixtureTranscript(scenario, recordedAt);
  store.reset();
  store.setTranscript(transcript);
  store.setGroup(
    transform(
      fixtureProposalGroup({
        scenario,
        sessionId: 'voice-test',
        recordedAt,
        timezoneOffsetMinutes: 0
      })
    )
  );
  store.patch({
    startedAt: recordedAt,
    timezoneOffsetMinutes: 0,
    state: 'proposal_review'
  });
  return transcript.text;
}

function duplicateGroup(group: VoiceProposalGroup): VoiceProposalGroup {
  return {
    ...group,
    proposals: group.proposals.map((proposal, index) =>
      index === 0
        ? {
            ...proposal,
            duplicateOfTransactionId: 'transaction-existing'
          }
        : proposal
    )
  };
}

function confirmedObligationGroup(
  group: VoiceProposalGroup
): VoiceProposalGroup {
  return {
    ...group,
    proposals: group.proposals.map((proposal, index) =>
      index === 0 && proposal.recurringSuggestion
        ? {
            ...proposal,
            obligationId:
              proposal.recurringSuggestion.candidateObligationIds[0],
            recurringSuggestion: {
              ...proposal.recurringSuggestion,
              confirmed: true
            }
          }
        : proposal
    )
  };
}

it('keeps an admitted locked local owner while automatic Voice recovery waits for online identity', async () => {
  const localSession = {
    ...authenticatedSession,
    restoration: 'local' as const
  };
  const lock = {
    enabled: true,
    autoLockDuration: 'immediate' as const,
    appLockStatus: 'locked' as const
  };
  useAppShellStore.setState({
    hydrated: true,
    session: localSession,
    privacyLock: lock,
    profileSetupStatus: 'complete'
  });
  let sdkOwner: string | null = null;
  const owner = jest.fn(async () => {
    if (!sdkOwner) throw new VoiceCaptureError('session_expired');
    return sdkOwner;
  });
  const request = jest.fn();
  const live = createLiveVoiceApiService({
    baseUrl: 'https://inert.invalid',
    owner,
    token: async () => 'fixture-token',
    request
  });
  const prior = voiceAnalyzerService.recoverPending;
  voiceAnalyzerService.recoverPending = live.recoverPending;
  const { unmount, client } = renderVoiceHook('on-demand');
  try {
    await act(async () => {
      await Promise.resolve();
    });
    expect(useAppShellStore.getState().session).toEqual(localSession);
    expect(useAppShellStore.getState().privacyLock).toEqual(lock);
    expect(owner).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    sdkOwner = authenticatedSession.userId;
    act(() =>
      useAppShellStore.setState({
        session: { ...authenticatedSession, restoration: 'restored' }
      })
    );
    await waitFor(() => expect(owner).toHaveBeenCalled());
    expect(useAppShellStore.getState().session?.status).toBe('authenticated');
    expect(useAppShellStore.getState().privacyLock).toEqual(lock);
  } finally {
    unmount();
    client.clear();
    voiceAnalyzerService.recoverPending = prior;
  }
});
it.each(['local demotion', 'owner change'] as const)(
  'fences stale automatic Voice auth failure after %s',
  async (change) => {
    useAppShellStore.setState({ session: authenticatedSession });
    let rejectFirst!: (error: unknown) => void;
    const firstOwner = new Promise<string>((_resolve, reject) => {
      rejectFirst = reject;
    });
    const owner = jest
      .fn()
      .mockReturnValueOnce(firstOwner)
      .mockResolvedValue('new-owner');
    const live = createLiveVoiceApiService({
      baseUrl: 'https://inert.invalid',
      owner,
      token: async () => 'fixture-token',
      request: jest.fn()
    });
    const prior = voiceAnalyzerService.recoverPending;
    voiceAnalyzerService.recoverPending = live.recoverPending;
    const { unmount, client } = renderVoiceHook('on-demand');
    try {
      await waitFor(() => expect(owner).toHaveBeenCalledTimes(1));
      const retained =
        change === 'local demotion'
          ? { ...authenticatedSession, restoration: 'local' as const }
          : { ...authenticatedSession, userId: 'new-owner' };
      act(() => useAppShellStore.setState({ session: retained }));
      await act(async () => {
        rejectFirst(new VoiceCaptureError('session_expired'));
        await Promise.resolve();
      });
      expect(useAppShellStore.getState().session).toEqual(retained);
      expect(useAppShellStore.getState().session?.status).toBe('authenticated');
    } finally {
      unmount();
      client.clear();
      voiceAnalyzerService.recoverPending = prior;
    }
  }
);
