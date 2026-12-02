import type { ClerkClientService } from '../../../src/identity/clerk-client.service';
import type { PlatformConfigService } from '../../../src/platform/config/platform-config.service';
import type { EngagementRepository } from '../../../src/engagement/engagement.repository';
import { EngagementWorker } from '../../../src/engagement/engagement.worker';
import type { SupportStorage } from '../../../src/engagement/support.storage';

it('ingests daily reminder candidates without dispatching a provider', async () => {
  const repository = {
    listReminderCandidates: jest.fn().mockResolvedValue([
      {
        kind: 'app',
        userId: 'user-1',
        locale: 'en',
        timeZone: 'Asia/Riyadh',
        baselineAt: '2026-09-01T00:00:00.000Z',
        evaluatedAt: '2026-09-05T00:00:00.000Z',
        inactiveDays: 4,
      },
    ]),
    loadSourceTemplatesBatch: jest.fn().mockResolvedValue([
      [
        {
          id: 'template-1',
          key: 'reminder.app_inactive.3d',
          locale: 'en',
          channel: 'in_app',
          template_version: 1,
          subject: 'How is your spending going?',
          body: 'Open Masarifi for a quick look.',
          enabled: true,
          quiet_hours: {},
        },
      ],
    ]),
    createNotificationsFromSources: jest.fn().mockResolvedValue(true),
    claimNotificationDeliveries: jest.fn(),
  };
  const worker = new EngagementWorker(
    repository as unknown as EngagementRepository,
    {} as SupportStorage,
    {} as ClerkClientService,
    { getRequired: () => 100 } as unknown as PlatformConfigService,
  );

  await expect(worker.runJob('notification.reminders.evaluate')).resolves.toBe(1);

  expect(repository.loadSourceTemplatesBatch).toHaveBeenCalledWith([
    expect.objectContaining({ event_type: 'reminder.app_inactive.3d' }),
  ]);
  expect(repository.createNotificationsFromSources).toHaveBeenCalledTimes(1);
  expect(repository.createNotificationsFromSources).toHaveBeenCalledWith([
    {
      source: expect.objectContaining({
        target_kind: 'home',
        cycle_baseline: '2026-09-01T00:00:00.000Z',
      }) as unknown,
      deliveries: expect.any(Array) as unknown,
    },
  ]);
  expect(repository.claimNotificationDeliveries).not.toHaveBeenCalled();
});

it('ingests one weekly summary per account and Friday, opening the home screen', async () => {
  const candidate = {
    userId: 'user-1',
    locale: 'ar',
    timeZone: 'Asia/Riyadh',
    weekEnd: '2026-12-04',
    evaluatedAt: '2026-12-04T07:30:00.000Z',
    expiresAt: '2026-12-05T21:00:00.000Z',
  };
  const repository = {
    listWeeklySummaryCandidates: jest.fn().mockResolvedValue([candidate, candidate]),
    loadSourceTemplatesBatch: jest.fn().mockImplementation(async (sources: unknown[]) =>
      sources.map(() => [
        {
          id: 'template-weekly',
          key: 'report.weekly_summary.v1',
          locale: 'ar',
          channel: 'push',
          template_version: 1,
          subject: 'ملخص أسبوعك جاهز',
          body: 'افتح مصاريفي وشوف وين راحت مصاريفك هالأسبوع.',
          enabled: true,
          quiet_hours: {},
        },
      ]),
    ),
    createNotificationsFromSources: jest.fn().mockResolvedValue(true),
    claimNotificationDeliveries: jest.fn(),
  };
  const worker = new EngagementWorker(
    repository as unknown as EngagementRepository,
    {} as SupportStorage,
    {} as ClerkClientService,
    { getRequired: () => 100 } as unknown as PlatformConfigService,
  );

  await expect(worker.runJob('notification.weekly_summary.evaluate')).resolves.toBe(2);

  const [entries] = repository.createNotificationsFromSources.mock.calls[0] as [
    { source: { source_event_id: string } }[],
  ];
  expect(entries[0]?.source).toEqual(
    expect.objectContaining({
      event_type: 'report.weekly_summary.v1',
      target_kind: 'home',
      cycle_baseline: '2026-12-04',
      expires_at: '2026-12-05T21:00:00.000Z',
    }),
  );
  // The same account and Friday always map to the same source event, so a
  // repeated run cannot create a second notification.
  expect(entries[0]?.source.source_event_id).toBe(entries[1]?.source.source_event_id);
  expect(repository.claimNotificationDeliveries).not.toHaveBeenCalled();
});

it('evaluates budget category alerts at most every 30 seconds while consuming sources', async () => {
  const repository = {
    evaluateBudgetAlerts: jest.fn().mockResolvedValue(undefined),
    claimSourceEvents: jest.fn().mockResolvedValue([]),
  };
  const worker = new EngagementWorker(
    repository as unknown as EngagementRepository,
    {} as SupportStorage,
    {} as ClerkClientService,
    { getRequired: () => 100 } as unknown as PlatformConfigService,
  );
  const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  await worker.runJob('source.consume');
  await worker.runJob('source.consume');
  expect(repository.evaluateBudgetAlerts).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1_030_000);
  await worker.runJob('source.consume');
  expect(repository.evaluateBudgetAlerts).toHaveBeenCalledTimes(2);
  expect(repository.claimSourceEvents).toHaveBeenCalledTimes(3);
  now.mockRestore();
});
