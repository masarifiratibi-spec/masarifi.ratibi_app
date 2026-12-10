import { createLiveAutomaticTrackingService } from './automatic-tracking-service';
import { captureLiveClerkIdentity } from './auth-service';
import { useAppShellStore } from '@/state/app-shell';

jest.mock('./auth-service', () => ({
  ...jest.requireActual('./auth-service'),
  captureLiveClerkIdentity: jest.fn()
}));
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn()
}));

it('sends JSON for each page of an authenticated SMS history undo', async () => {
  const previous = useAppShellStore.getState().session;
  useAppShellStore.setState({ session: {
    userId: 'a', status: 'authenticated', method: 'google',
    restoration: 'restored', issuedAt: 1, expiresAt: 9999999999999
  } });
  jest.mocked(captureLiveClerkIdentity).mockResolvedValue({
    userId: 'a', sessionId: 'session-a', token: 'token', assertCurrent: async () => undefined
  });
  const runId = '757b441f-c284-48ab-bdbd-947d22e71a13';
  let pages = 0;
  const request = jest.fn(async (url: unknown, options?: RequestInit) => {
    expect(String(url)).toContain(`/sms-history/${runId}/undo`);
    expect(options?.method).toBe('POST');
    expect(new Headers(options?.headers).get('content-type')).toBe('application/json');
    expect(options?.body).toBe('{}');
    return new Response(JSON.stringify({ complete: ++pages === 2, removed: pages }));
  });
  try {
    const service = createLiveAutomaticTrackingService({ request: request as typeof fetch });
    await expect(service.undoSmsHistory?.('a', runId)).resolves.toBe(2);
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    useAppShellStore.setState({ session: previous });
  }
});

it.each(
  (['clear', 'mode', 'keywords', 'sender'] as const).flatMap((kind) =>
    (['read', 'token'] as const).map((stage) => [kind, stage] as const)
  )
)(
  'does not apply a %s command to a replacement owner during %s',
  async (kind, stage) => {
    const previous = useAppShellStore.getState().session;
    const session = {
      userId: 'a',
      status: 'authenticated' as const,
      method: 'google' as const,
      restoration: 'restored' as const,
      issuedAt: 1,
      expiresAt: 9999999999999
    };
    useAppShellStore.setState({ session });
    jest.mocked(captureLiveClerkIdentity).mockImplementation(async () => {
      if (stage === 'token')
        useAppShellStore.setState({ session: { ...session, userId: 'b' } });
      return {
        userId: 'a',
        token: 'token',
        sessionId: 'session-a',
        assertCurrent: async () => undefined
      };
    });
    const request = jest.fn(async (_url: unknown, options?: RequestInit) => {
      if (options?.method === 'GET' && stage === 'read')
        useAppShellStore.setState({ session: { ...session, userId: 'b' } });
      return new Response(
        JSON.stringify(
          kind === 'mode'
            ? { sourceRetentionDays: 0, historyRetentionDays: 7, version: 1 }
            : { items: [], nextCursor: null }
        ),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });
    const service = createLiveAutomaticTrackingService({
      token: async () => 'token',
      request: request as typeof fetch
    });
    try {
      const command =
        kind === 'clear'
          ? service.clearHistory()
          : kind === 'mode'
            ? service.setMode('paused')
            : kind === 'keywords'
              ? service.saveKeywordRules(
                  [
                    {
                      id: 'draft',
                      group: 'financial',
                      language: 'en',
                      value: 'salary',
                      normalizedValue: 'salary',
                      origin: 'custom',
                      enabled: true
                    }
                  ],
                  []
                )
              : service.saveSenderRule({
                  sender: 'Bank',
                  displayLabel: 'Bank',
                  institutionKey: null,
                  origin: 'custom',
                  enabled: true,
                  trusted: false
                });
      await expect(command).rejects.toMatchObject({
        code: 'permission_required'
      });
      expect(
        request.mock.calls.every(([, options]) => options?.method === 'GET')
      ).toBe(true);
    } finally {
      useAppShellStore.setState({ session: previous });
    }
  }
);
