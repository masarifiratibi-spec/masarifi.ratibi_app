import { randomUUID } from 'node:crypto';

import { createLivePool, describeLiveDatabase } from '../../live-database';

describeLiveDatabase('budget FX in the minor units of the budget currency', () => {
  const pool = createLivePool();
  afterAll(() => pool.onModuleDestroy());

  it.each([
    { base: 'KWD', quote: 'SAR', rate: '12', expense: 1000, refund: 250, gross: 1200, net: 900 },
    { base: 'JPY', quote: 'KWD', rate: '0.00235', expense: 15, refund: 2, gross: 35, net: 30 },
    { base: 'KWD', quote: 'JPY', rate: '498', expense: 1001, refund: 10, gross: 498, net: 493 },
    { base: 'USD', quote: 'SAR', rate: '3.75', expense: 401, refund: 1, gross: 1504, net: 1500 },
    { base: 'SAR', quote: 'SAR', rate: null, expense: 123, refund: 20, gross: 123, net: 103 },
  ])('converts a $base purchase and its refund into $quote', async (sample) => {
    const owner = `budget_fx_${randomUUID()}`;
    const category = randomUUID();
    const budget = randomUUID();
    const expense = randomUUID();
    await pool.withClient(async (client) => {
      await client.query('begin');
      try {
        await client.query('set local role masarifi_migration');
        await client.query("select set_config('request.jwt.claims',$1,true)", [
          JSON.stringify({ role: 'authenticated', sub: owner, sid: 'budget-fx' }),
        ]);
        await client.query("insert into public.profiles(id,status) values($1,'active')", [owner]);
        await client.query(
          `insert into public.categories(id,user_id,kind,label_ar,label_en)
           values($1,$2,'expense','طعام','Food')`,
          [category, owner],
        );
        await client.query(
          `insert into public.budgets(id,user_id,name,currency_code,period_start,period_end,total_minor,status)
           values($1,$2,'Travel',$3,'2020-01-01','2020-01-31',10000,'active')`,
          [budget, owner, sample.quote],
        );
        await client.query(
          `insert into public.budget_categories(user_id,budget_id,category_id,limit_minor)
           values($1,$2,$3,10000)`,
          [owner, budget, category],
        );
        if (sample.rate !== null) {
          await client.query(
            `insert into public.exchange_rates(base_currency,quote_currency,rate,effective_at,provider)
             values($1,$2,$3,'2020-01-15T12:00:00Z','budget-fx-fixture')`,
            [sample.base, sample.quote, sample.rate],
          );
        }
        await client.query(
          `insert into public.transactions(id,user_id,kind,status,amount_minor,currency_code,category_id,title,occurred_at)
           values($1,$2,'expense','confirmed',$3,$4,$5,'Purchase','2020-01-15T12:00:00Z')`,
          [expense, owner, sample.expense, sample.base, category],
        );
        const readTotals = async () => {
          await client.query('set local role masarifi_api');
          const result = await client.query<{
            spent_minor: string;
            prior_spent_minor: string;
            remaining_minor: string;
            data_state: string;
          }>(
            `select spent_minor,prior_spent_minor,remaining_minor,data_state
             from public.v_budget_utilization where budget_id=$1 and category_id=$2`,
            [budget, category],
          );
          return result.rows;
        };
        expect(await readTotals()).toEqual([
          {
            spent_minor: String(sample.gross),
            prior_spent_minor: String(sample.gross),
            remaining_minor: String(10000 - sample.gross),
            data_state: 'complete',
          },
        ]);
        await client.query('set local role masarifi_migration');
        await client.query(
          `insert into public.transactions(user_id,kind,status,amount_minor,currency_code,reverses_transaction_id,title,occurred_at)
           values($1,'refund','confirmed',$2,$3,$4,'Refund','2020-01-15T12:01:00Z')`,
          [owner, sample.refund, sample.base, expense],
        );
        expect(await readTotals()).toEqual([
          {
            spent_minor: String(sample.net),
            prior_spent_minor: String(sample.net),
            remaining_minor: String(10000 - sample.net),
            data_state: 'complete',
          },
        ]);
      } finally {
        await client.query('rollback');
      }
    });
  });
});
