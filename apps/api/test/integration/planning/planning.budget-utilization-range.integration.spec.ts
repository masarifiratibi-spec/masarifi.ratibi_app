import { randomUUID } from 'node:crypto';

import { PlanningRepository } from '../../../src/planning/planning.repository';
import { createLivePool, describeLiveDatabase, withFixtureOwner } from '../../live-database';

describeLiveDatabase('budget summary utilization range', () => {
  const pool = createLivePool();
  const repository = new PlanningRepository(pool);
  afterAll(() => pool.onModuleDestroy());

  it.each([
    { limit: 1, spend: 300_000, bps: 3_000_000_000 },
    { limit: 10_000, spend: 2_147_483_647, bps: 2_147_483_647 },
    { limit: 10_000, spend: 2_147_483_648, bps: 2_147_483_648 },
    { limit: 10_000, spend: -2_147_483_648, bps: -2_147_483_648 },
    { limit: 10_000, spend: -2_147_483_649, bps: -2_147_483_649 },
    { limit: 300, spend: 100, bps: 3333 },
    { limit: 300, spend: -100, bps: -3333 },
    { limit: 300, spend: 0, bps: 0 },
    { limit: 0, spend: 100, bps: null },
  ])('returns $bps bps for $spend minor against $limit minor', async ({ limit, spend, bps }) => {
    const owner = `budget_range_${randomUUID()}`;
    const budget = randomUUID();
    const category = randomUUID();
    await withFixtureOwner(pool, owner, async (client) => {
      await client.query('set local role masarifi_migration');
      await client.query("insert into public.profiles(id,status) values($1,'active')", [owner]);
      await client.query(
        `insert into public.categories(id,user_id,kind,label_ar,label_en)
         values($1,$2,'expense','فئة','Category')`,
        [category, owner],
      );
      await client.query(
        `insert into public.budgets(id,user_id,name,currency_code,period_start,period_end,total_minor,status)
         values($1,$2,'Range','SAR','2025-01-01','2025-01-31',$3,'active')`,
        [budget, owner, Math.max(limit, 1)],
      );
      await client.query(
        'insert into public.budget_categories(user_id,budget_id,category_id,limit_minor) values($1,$2,$3,$4)',
        [owner, budget, category, limit],
      );
      if (spend === 0) return;
      const expense = randomUUID();
      // A refund of a prior-period expense produces negative net spend in the budget period.
      const expenseDate = spend < 0 ? '2024-12-10' : '2025-01-10';
      await client.query(
        `insert into public.transactions(id,user_id,kind,status,amount_minor,currency_code,category_id,title,occurred_at,created_at)
         values($1,$2,'expense','confirmed',$3,'SAR',$4,'Expense',$5,$5)`,
        [expense, owner, Math.abs(spend), category, expenseDate],
      );
      if (spend < 0) {
        await client.query(
          `insert into public.transactions(user_id,kind,status,amount_minor,currency_code,reverses_transaction_id,title,occurred_at,created_at)
           values($1,'refund','confirmed',$2,'SAR',$3,'Refund','2025-01-10','2025-01-10')`,
          [owner, -spend, expense],
        );
      }
    });

    const principal = { userId: owner, sessionId: 'range-test', factorAgeSeconds: 0 };
    await expect(
      repository.getBudgetSummary(principal, budget, 'budget-range'),
    ).resolves.toMatchObject({
      spentMinor: String(spend),
      items: [{ categoryId: category, spentMinor: String(spend), utilizationBps: bps }],
    });
  });
});
