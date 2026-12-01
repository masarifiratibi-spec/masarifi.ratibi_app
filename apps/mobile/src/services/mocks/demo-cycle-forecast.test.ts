import { createDemoTransactions } from '@/domain/core-finance-seeds';
import { createDemoFinancialPlanningSeed } from '@/domain/financial-planning-seeds';
import { FinancialPlanningRepository } from '@/storage/financial-planning-repository';
import { createMockFinancialPlanningService } from './financial-planning-service';

it('includes covered zero-spend days and the demo reserve after the warmup', async () => {
  const timeZone = 'Asia/Riyadh';
  let now = Date.parse('2026-12-02T12:00:00Z');
  const repository = new FinancialPlanningRepository(
    createDemoFinancialPlanningSeed(now, timeZone)
  );
  const rows = createDemoTransactions(now);
  const service = createMockFinancialPlanningService(
    repository,
    false,
    async () => rows,
    { now: () => now, useDemoForecast: true }
  );
  await expect(
    service.getSalaryOverview({ today: '2026-12-02', timeZone })
  ).resolves.toMatchObject({
    cycleForecast: {
      forecastMinor: null,
      status: null,
      unavailableReason: 'insufficient-history'
    }
  });
  now = Date.parse('2026-12-05T09:00:00Z');
  await expect(
    service.getSalaryOverview({ today: '2026-12-05', timeZone })
  ).resolves.toMatchObject({
    remaining: { value: { minorUnits: 840_625 } },
    cycleForecast: {
      availableMinor: 840_625,
      completedDays: 3,
      remainingDays: 27,
      paceNumeratorMinor: 209_375,
      forecastMinor: -1_043_750,
      status: 'red'
    }
  });
});

it('withholds the forecast when a demo profile has no supported cycle schedule', async () => {
  const now = Date.parse('2026-12-05T09:00:00Z');
  const timeZone = 'Asia/Riyadh';
  const seed = createDemoFinancialPlanningSeed(now, timeZone);
  const repository = new FinancialPlanningRepository({
    ...seed,
    salaryProfiles: [{ ...seed.salaryProfiles[0], frequency: 'weekly' }]
  });
  const service = createMockFinancialPlanningService(
    repository,
    false,
    async () => createDemoTransactions(now),
    { now: () => now, useDemoForecast: true }
  );
  await expect(
    service.getSalaryOverview({ today: '2026-12-05', timeZone })
  ).resolves.toMatchObject({
    cycleForecast: {
      forecastMinor: null,
      status: null,
      unavailableReason: 'invalid-horizon'
    }
  });
});
