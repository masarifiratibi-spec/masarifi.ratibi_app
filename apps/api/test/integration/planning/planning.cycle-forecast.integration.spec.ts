import { randomUUID } from 'node:crypto';

import { Pool, type PoolClient } from 'pg';

import { EngagementRepository } from '../../../src/engagement/engagement.repository';
import { LedgerRepository } from '../../../src/ledger/ledger.repository';
import { PlanningRepository } from '../../../src/planning/planning.repository';
import { PlanningService } from '../../../src/planning/planning.service';
import { describeLiveDatabase } from '../../live-database';

const zone = 'Asia/Riyadh';

describeLiveDatabase('salary cycle forecast through the owner planning summary', () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  let fixtureClient: PoolClient | undefined;
  function activeClient() {
    if (!fixtureClient) throw new Error('FORECAST_FIXTURE_CONNECTION_MISSING');
    return fixtureClient;
  }
  let period: string;
  let today: string;

  // Run the real repository against savepoints inside a test-owned transaction.
  // A disconnect or interrupted run rolls all fixtures and coverage changes back.
  const fixturePool = {
    withClient: async (action: (connection: unknown) => Promise<unknown>) =>
      action({
        query: (query: string, values?: unknown[]) => {
          const client = activeClient();
          if (query.startsWith('begin')) return client.query('savepoint summary_read');
          if (query === 'commit') return client.query('reset role; release savepoint summary_read');
          if (query === 'rollback')
            return client.query(
              'rollback to savepoint summary_read; release savepoint summary_read',
            );
          return client.query(query, values);
        },
      }),
  } as never;
  const repository = new PlanningRepository(fixturePool);
  const service = new PlanningService(repository);

  async function write(action: (connection: PoolClient) => Promise<void>) {
    const client = activeClient();
    await client.query('savepoint forecast_fixture; set local role masarifi_migration');
    try {
      await action(client);
      await client.query('reset role; release savepoint forecast_fixture');
    } catch (error) {
      await client.query(
        'rollback to savepoint forecast_fixture; release savepoint forecast_fixture',
      );
      throw error;
    }
  }

  beforeEach(async () => {
    fixtureClient = await pool.connect();
    await fixtureClient.query('begin isolation level repeatable read');
    await write(async (connection) => {
      const clock = (
        await connection.query<{ day: string; month: string }>(
          `select to_char(now() at time zone $1,'YYYY-MM-DD') as day,
           to_char(now() at time zone $1,'YYYY-MM') as month`,
          [zone],
        )
      ).rows[0];
      if (!clock) throw new Error('FORECAST_FIXTURE_CLOCK_MISSING');
      period = clock.month;
      today = clock.day;
      await connection.query(
        "update private.cycle_forecast_opening_coverage set started_at=now()-interval '2 days'",
      );
    });
  });

  afterEach(async () => {
    if (fixtureClient) {
      try {
        await fixtureClient.query('rollback');
      } finally {
        fixtureClient.release(true);
        fixtureClient = undefined;
      }
    }
  });
  afterAll(() => pool.end());

  function read(owner: string, options: Record<string, string> = {}) {
    return service.getPlanningSummary(
      { userId: owner, sessionId: 'forecast-session', factorAgeSeconds: 0 },
      { period, asOf: today, includeCycleForecast: 'true', ...options },
      'cycle-forecast-test',
    );
  }

  async function transaction(
    client: PoolClient,
    owner: string,
    kind: string,
    amount: number,
    localOffset: number,
    options: { status?: string; original?: string; currency?: string } = {},
  ) {
    const id = randomUUID();
    await client.query(
      `insert into public.transactions(id,user_id,kind,status,amount_minor,currency_code,title,occurred_at,reverses_transaction_id)
       values($1,$2,$3,$4,$5,$6,'Forecast fixture',
         (($7::date+$8::integer)::timestamp at time zone $9::text),$10)`,
      [
        id,
        owner,
        kind,
        options.status ?? 'confirmed',
        amount,
        options.currency ?? 'SAR',
        today,
        localOffset,
        zone,
        options.original ?? null,
      ],
    );
    return id;
  }

  async function seed({
    opening = 240000,
    purchases = [18000, 18000, 18000],
    days = 10,
    observed = 3,
    partialFirstDay = true,
    reserved = 0,
  }: {
    opening?: number;
    purchases?: number[];
    days?: number;
    observed?: number;
    partialFirstDay?: boolean;
    reserved?: number;
  } = {}) {
    const owner = `forecast_${randomUUID()}`;
    const salary = randomUUID();
    const obligation = randomUUID();
    const due = randomUUID();
    const firstOffset = -(observed + Number(partialFirstDay));
    const income = Math.max(
      1,
      opening + purchases.reduce((total, value) => total + value, 0) + reserved,
    );
    const expenses: string[] = [];
    await write(async (client) => {
      await client.query(
        "insert into public.profiles(id,status,timezone,created_at) values($1,'active',$2,now()-interval '30 days')",
        [owner, zone],
      );
      await client.query(
        `insert into public.salary_profiles(id,user_id,name,amount_minor,currency_code,frequency,expected_day)
         values($1,$2,'Salary',600000,'SAR','monthly',25)`,
        [salary, owner],
      );
      const receiptTx = await transaction(client, owner, 'income', income, firstOffset);
      if (partialFirstDay) {
        await client.query(
          "update public.transactions set occurred_at=occurred_at+interval '6 hours' where id=$1",
          [receiptTx],
        );
      }
      await client.query(
        `insert into public.salary_receipts(user_id,salary_profile_id,transaction_id,expected_at,received_at,amount_minor,status)
         select $1,$2,t.id,t.occurred_at,t.occurred_at,t.amount_minor,'received'
         from public.transactions t where t.id=$3`,
        [owner, salary, receiptTx],
      );
      await client.query(
        `insert into public.salary_receipts(user_id,salary_profile_id,expected_at,amount_minor,status)
         values($1,$2,(($3::date+$4::integer)::timestamp at time zone $5::text),600000,'expected')`,
        [owner, salary, today, days, zone],
      );
      for (const [index, amount] of purchases.entries()) {
        if (amount)
          expenses.push(await transaction(client, owner, 'expense', amount, -observed + index));
      }
      if (reserved) {
        await client.query(
          `insert into public.obligations(id,user_id,name,direction,type,schedule_kind,currency_code,principal_minor,
            installment_amount_minor,installment_count,frequency,expected_day,start_date,status)
           values($1,$2,'Payable','payable','bill','fixed_term','SAR',$3,$3,1,'monthly',10,$4::date,'active')`,
          [obligation, owner, reserved, today],
        );
        await client.query(
          `insert into public.obligation_schedule_items(id,user_id,obligation_id,due_at,amount_minor,sequence_no)
           values($1,$2,$3,(($4::date+1)::timestamp at time zone $5::text),$6,1)`,
          [due, owner, obligation, today, zone, reserved],
        );
      }
      // Seed historical fixtures as already present before local midnight.
      await client.query('delete from private.cycle_forecast_opening_changes where user_id=$1', [
        owner,
      ]);
    });
    return { owner, obligation, due, expenses };
  }

  it.each([8, 7, 6])(
    'shows all outstanding payments strictly before payday at %i days',
    async (days) => {
      const { owner, obligation, due } = await seed({ days, reserved: 6000 });
      await write(async (client) => {
        await client.query(
          "update public.obligation_schedule_items set due_at=(($2::date+1)::timestamp at time zone $3),paid_minor=2000,status='partial' where id=$1",
          [due, today, zone],
        );
        await client.query(
          `insert into public.obligation_schedule_items(id,user_id,obligation_id,sequence_no,due_at,amount_minor,kind,status)
        select gen_random_uuid(),$1,$2,k,(($3::date+case when k=103 then $4::integer else 1 end)::timestamp at time zone $5),100,'installment','due'
        from generate_series(2,103) k`,
          [owner, obligation, today, days, zone],
        );
      });
      const result = (await read(owner)) as {
        cycleForecast: { finalWeekPayments?: { scheduleItemId: string; remainingMinor: string }[] };
      };
      if (days === 8) expect(result.cycleForecast.finalWeekPayments).toBeUndefined();
      else {
        expect(result.cycleForecast.finalWeekPayments).toHaveLength(102);
        expect(result.cycleForecast.finalWeekPayments).toContainEqual(
          expect.objectContaining({ scheduleItemId: due, remainingMinor: '4000' }),
        );
      }
    },
  );
  it('replaces an undelivered installment reminder when the owner moves it to the due day', async () => {
    const { owner, obligation } = await seed({ reserved: 6000 });
    await write(async (client) => {
      await client.query(
        "update public.obligations set reminder_timing='due.before_2d' where id=$1",
        [obligation],
      );
      await client.query(
        'update public.obligation_schedule_items set due_at=$2::date::timestamp at time zone $3 where obligation_id=$1',
        [obligation, today, zone],
      );
      await client.query(
        "select private.enqueue_installment_reminders(now()-interval '2 days',1000)",
      );
      await client.query("update public.obligations set reminder_timing='due.today' where id=$1", [
        obligation,
      ]);
      await client.query('select private.enqueue_installment_reminders(now(),1000)');
      await client.query('select private.enqueue_installment_reminders(now(),1000)');
      const events = await client.query<{ eligible: boolean }>(
        `insert into public.notification_events(source_event_id,user_id,type,title,body_safe)
         select id,$1,event_type,'Reminder','Installment' from private.outbox_events
         where event_type='planning.obligation_due_soon.v1' and payload->>'obligationId'=$2 returning id`,
        [owner, obligation],
      );
      expect(events.rowCount).toBe(2);
      const eligibility = await client.query<{ eligible: boolean }>(
        `select eligible from public.notification_events n join private.outbox_events o on o.id=n.source_event_id
         cross join lateral private.installment_reminder_delivery(n.id,n.user_id,'push')
         where n.user_id=$1 and o.payload->>'obligationId'=$2 order by o.payload->>'scheduledDay'`,
        [owner, obligation],
      );
      expect(eligibility.rows.map((r) => r.eligible)).toEqual([false, true]);
    });
  });

  it('updates final-week amounts and removes paid or cancelled installments', async () => {
    const { owner, due, obligation } = await seed({ days: 7, reserved: 6000 });
    const setPaid = (paid: number, status: string) =>
      write(async (client) => {
        await client.query(
          'update public.obligation_schedule_items set paid_minor=$2,status=$3 where id=$1',
          [due, paid, status],
        );
      });
    await setPaid(2000, 'partial');
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: { finalWeekPayments: [{ scheduleItemId: due, remainingMinor: '4000' }] },
    });
    await setPaid(6000, 'paid');
    await expect(read(owner)).resolves.toMatchObject({ cycleForecast: { finalWeekPayments: [] } });
    await setPaid(0, 'due');
    await write(async (client) => {
      await client.query(
        "update public.obligations set status='archived',deleted_at=now() where id=$1",
        [obligation],
      );
    });
    await expect(read(owner)).resolves.toMatchObject({ cycleForecast: { finalWeekPayments: [] } });
  });

  it('keeps final-week payments visible when the opening limit cannot be reconstructed', async () => {
    const { owner } = await seed({ days: 6, observed: 1, purchases: [] });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: { openingThresholdMinor: null, finalWeekPayments: [] },
    });
  });
  // T7 week-one fix: the alert comes early, once today's spend passes 80% of the limit.
  it('notifies once when daily spend passes 80% of the 100 SAR limit, including after another expense', async () => {
    const { owner } = await seed({ opening: 100000, days: 10 });
    const accountId = randomUUID();
    await write(async (client) => {
      await client.query(
        "insert into public.accounts(id,user_id,name,type,currency_code,automatic_tracking_enabled) values($1,$2,'Bank','bank','SAR',true)",
        [accountId, owner],
      );
    });
    await write(async (client) => {
      await client.query(
        'insert into public.tracking_preferences(user_id,enabled) values($1,true) on conflict(user_id) do update set enabled=true',
        [owner],
      );
    });
    const ledger = new LedgerRepository(fixturePool);
    for (const [source, expense, spent, alerts] of [
      ['manual', 8000, 8000, 0],
      ['tracking-import', 100, 8100, 1],
      ['voice', 500, 8600, 1],
    ] as const) {
      await ledger.mutate({
        operation: 'createTransaction',
        scope: 'ledger.transaction.create',
        principal: { userId: owner, sessionId: 'salary-test', factorAgeSeconds: 0 },
        command: {
          kind: 'expense',
          amountMinor: expense,
          currency: 'SAR',
          accountId,
          categoryId: null,
          title: 'Daily spend',
          merchant: null,
          paymentMethod: null,
          note: null,
          occurredAt: new Date(today + 'T00:00:00+03:00').toISOString(),
          source,
          externalRef: null,
        },
        requestId: randomUUID(),
        idempotencyKey: randomUUID(),
        status: 201,
      });
      await expect(read(owner)).resolves.toMatchObject({
        cycleForecast: { openingThresholdMinor: 10000, todaySpendingMinor: spent },
      });
      // Flush commit-time work inside the rollback-only fixture.
      await activeClient().query('set constraints all immediate; set constraints all deferred');
      const count = await activeClient().query<{ alerts: number }>(
        "select count(*)::int as alerts from private.outbox_events where event_type='planning.salary_daily_limit_crossed.v1' and payload->>'userId'=$1",
        [owner],
      );
      expect(count.rows[0]?.alerts).toBe(alerts);
    }
    for (const amount of [9000, 10000]) {
      await write(async (client) => {
        await client.query(
          "update public.transactions set amount_minor=$2 where user_id=$1 and title='Daily spend' and source='manual'",
          [owner, amount],
        );
      });
      await activeClient().query('set constraints all immediate; set constraints all deferred');
      await expect(read(owner)).resolves.toMatchObject({
        cycleForecast: { todaySpendingMinor: amount + 600 },
      });
      const count = await activeClient().query<{ alerts: number }>(
        "select count(*)::int as alerts from private.outbox_events where event_type='planning.salary_daily_limit_crossed.v1' and payload->>'userId'=$1",
        [owner],
      );
      expect(count.rows[0]?.alerts).toBe(1);
    }
  });
  it('checks the committed batch once and uses current privacy and locale for inbox and push', async () => {
    const { owner } = await seed({ opening: 100000, days: 10 });
    const engagement = new EngagementRepository(fixturePool, { getRequired: () => false } as never);
    const principal = { userId: owner, sessionId: 'forecast-session', factorAgeSeconds: 0 };
    const eventType = 'planning.salary_daily_limit_crossed.v1';
    let eventId = '';
    await write(async (client) => {
      for (let i = 0; i < 3; i++) await transaction(client, owner, 'expense', 6000, 0);
      await client.query('set constraints all immediate; set constraints all deferred');
      const result = await client.query<{ id: string }>(
        `insert into public.notification_events(source_event_id,user_id,type,title,body_safe)
         select id,$1,event_type,'Masarifi','Generic' from private.outbox_events
         where payload->>'userId'=$1 and payload->>'spentMinor'='18000' and payload->>'limitMinor'='10000'
         and event_type=$2 returning id`,
        [owner, eventType],
      );
      expect(result.rowCount).toBe(1);
      if (!result.rows[0]) throw new Error('DAILY_LIMIT_EVENT_MISSING');
      eventId = result.rows[0].id;
      await client.query("update public.profiles set locale='en' where id=$1", [owner]);
      await client.query(
        `insert into public.user_preferences(user_id,privacy_settings) values($1,'{"hideBalances":false}')
        on conflict(user_id) do update set privacy_settings=excluded.privacy_settings`,
        [owner],
      );
      await client.query(
        'delete from public.notification_preferences where user_id=$1 and event_type=$2',
        [owner, eventType],
      );
      await client.query(
        `insert into public.notification_preferences(user_id,event_type,channel,enabled)
        values($1,'planning.budget_category_threshold.v1','push',false)
        on conflict(user_id,channel,event_type) do update set enabled=false`,
        [owner],
      );
    });
    const prefs = await engagement.execute(principal, {
      operation: 'getNotificationPreferences',
      requestId: 'test',
    });
    const matrix = prefs as { items: unknown[] };
    expect(matrix.items).toContainEqual(
      expect.objectContaining({ eventType, channel: 'push', enabled: false }),
    );
    expect(matrix.items).toContainEqual(
      expect.objectContaining({ eventType, channel: 'in_app', enabled: true }),
    );
    const detail = () =>
      engagement.execute(principal, {
        operation: 'getNotification',
        params: { id: eventId },
        requestId: 'test',
      });
    const list = () =>
      engagement.execute(principal, { operation: 'listNotifications', requestId: 'test' });
    // At today's rate (180 SAR on every day left after today) against what is left now.
    const forecast = (
      (await read(owner)) as { cycleForecast: { availableMinor: number; remainingDays: number } }
    ).cycleForecast;
    const overshoot = 18000 * Math.max(forecast.remainingDays - 1, 0) - forecast.availableMinor;
    const overshootText = `${(overshoot / 100).toFixed(2)} SAR`;
    const english =
      'You spent 180.00 SAR today. Your limit was 100.00 SAR, so you are 80.00 SAR over.' +
      (overshoot > 0
        ? ` At this rate you would go over this month's budget by ${overshootText}.`
        : '');
    await expect(detail()).resolves.toMatchObject({ body: english });
    await expect(list()).resolves.toMatchObject({
      items: [expect.objectContaining({ body: english })],
    });
    await expect(engagement.dailySalaryLimitDelivery(eventId, owner)).resolves.toMatchObject({
      eligible: false,
    });
    await write(async (client) => {
      await client.query("update public.profiles set locale='ar' where id=$1", [owner]);
      await client.query(
        "insert into public.notification_preferences(user_id,event_type,channel,enabled) values($1,$2,'push',true)",
        [owner, eventType],
      );
    });
    await expect(engagement.dailySalaryLimitDelivery(eventId, owner)).resolves.toMatchObject({
      eligible: true,
      body: null,
    });
    await write(async (client) => {
      await client.query(
        `update public.user_preferences set privacy_settings=privacy_settings || '{"hideAmountsOnLockScreen":false}' where user_id=$1`,
        [owner],
      );
    });
    const arabic =
      'صرفت اليوم 180.00 SAR، وحدك 100.00 SAR. تجاوزت الحد بمقدار 80.00 SAR.' +
      (overshoot > 0 ? ` لو كمّلت بهالمعدل تتجاوز ميزانية الشهر بـ${overshootText}.` : '');
    await expect(engagement.dailySalaryLimitDelivery(eventId, owner)).resolves.toMatchObject({
      eligible: true,
      body: arabic,
    });
    await expect(detail()).resolves.toMatchObject({ body: arabic });
    await write(async (client) => {
      await client.query(
        `update public.user_preferences set privacy_settings=privacy_settings || '{"hideBalances":true}' where user_id=$1`,
        [owner],
      );
    });
    await expect(detail()).resolves.toMatchObject({ body: 'Generic' });
    await expect(list()).resolves.toMatchObject({
      items: [expect.objectContaining({ body: 'Generic' })],
    });
    await expect(engagement.dailySalaryLimitDelivery(eventId, owner)).resolves.toMatchObject({
      eligible: true,
      body: null,
    });
  });

  it('compares net edits across a batch, excluding expenses linked to obligation payments at commit', async () => {
    const { owner, obligation } = await seed({ opening: 100000, days: 10, reserved: 10000 });
    const flush = async () => {
      await activeClient().query('set constraints all immediate; set constraints all deferred');
      return (
        await activeClient().query<{ spent: string }>(
          "select payload->>'spentMinor' spent from private.outbox_events where payload->>'userId'=$1 and event_type='planning.salary_daily_limit_crossed.v1'",
          [owner],
        )
      ).rows.map((r) => r.spent);
    };
    let changed = '';
    await write(async (client) => {
      changed = await transaction(client, owner, 'expense', 1000, 0);
      await transaction(client, owner, 'expense', 6000, 0);
      const linked = await transaction(client, owner, 'expense', 90000, 0);
      await client.query(
        `insert into public.obligation_payments(user_id,obligation_id,transaction_id,paid_at,amount_minor,payment_case,allocation_intent)
        values($1,$2,$3,now()+interval '2 minutes',90000,'full','current')`,
        [owner, obligation, linked],
      );
    });
    await expect(flush()).resolves.toEqual([]);
    await write(async (client) => {
      await client.query('update public.transactions set amount_minor=12000 where id=$1', [
        changed,
      ]);
      await client.query('update public.transactions set amount_minor=1500 where id=$1', [changed]);
    });
    await expect(flush()).resolves.toEqual([]);
    await write(async (client) => {
      await client.query('update public.transactions set amount_minor=2100 where id=$1', [changed]);
    });
    // 8100 is past 80% of the 100 SAR limit.
    await expect(flush()).resolves.toEqual(['8100']);
  });

  it.each([
    { pace: 18000, forecast: 60000, status: 'green' },
    { pace: 23000, forecast: 10000, status: 'yellow' },
    { pace: 24000, forecast: 0, status: 'yellow' },
    { pace: 26000, forecast: -20000, status: 'red' },
    { pace: 21600, forecast: 24000, status: 'green' },
  ])(
    'classifies the displayed signed forecast for pace $pace',
    async ({ pace, forecast, status }) => {
      const { owner } = await seed({ purchases: [pace, pace, pace] });
      await expect(read(owner)).resolves.toMatchObject({
        cycleForecast: {
          unavailableReason: null,
          currencyCode: 'SAR',
          forecastMinor: forecast,
          paceMinor: pace,
          openingThresholdMinor: 24000,
          completedDays: 3,
          remainingDays: 10,
          status,
        },
      });
    },
  );

  it('keeps local opening evidence across before-first-read purchases, backdated income and reservation edits', async () => {
    const { owner, due } = await seed({ reserved: 30000 });
    await write(async (client) => {
      await transaction(client, owner, 'expense', 10000, 0);
      await transaction(client, owner, 'income', 10000, -1);
      await client.query(
        'update public.obligation_schedule_items set amount_minor=50000 where id=$1',
        [due],
      );
    });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: {
        availableMinor: 220000,
        todaySpendingMinor: 10000,
        forecastMinor: 50000,
        openingThresholdMinor: 24000,
        status: 'green',
      },
    });
    await write(async (client) => {
      await transaction(client, owner, 'expense', 50000, 0);
      await client.query(
        'update public.obligation_schedule_items set amount_minor=30000 where id=$1',
        [due],
      );
    });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: {
        availableMinor: 190000,
        todaySpendingMinor: 60000,
        forecastMinor: 28000,
        openingThresholdMinor: 24000,
        status: 'green',
      },
    });
  });

  it('counts confirmed refunds once and keeps the original gross purchase in the pace', async () => {
    const { owner, expenses } = await seed({ purchases: [30000, 24000, 24000] });
    let refund = '';
    await write(async (client) => {
      refund = await transaction(client, owner, 'refund', 30000, 0, {
        status: 'pending',
        original: expenses[0],
      });
    });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: { forecastMinor: -20000, status: 'red', openingThresholdMinor: 24000 },
    });
    await write(async (client) => {
      await client.query("update public.transactions set status='confirmed' where id=$1", [refund]);
    });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: {
        forecastMinor: 10000,
        status: 'yellow',
        paceMinor: 26000,
        openingThresholdMinor: 24000,
      },
    });
  });

  it('honours corrections and reversals and excludes linked obligation payments and another currency', async () => {
    const { owner, obligation, expenses } = await seed({ reserved: 10000 });
    await write(async (client) => {
      await client.query("update public.transactions set status='reversed' where id=$1", [
        expenses[0],
      ]);
      await transaction(client, owner, 'reversal', 18000, 0, { original: expenses[0] });
      await client.query('update public.transactions set amount_minor=21000 where id=$1', [
        expenses[1],
      ]);
      await client.query(
        "update public.transactions set status='deleted',deleted_at=now() where id=$1",
        [expenses[2]],
      );
      const prior = await transaction(client, owner, 'expense', 99999, -22, { status: 'reversed' });
      await transaction(client, owner, 'reversal', 99999, 0, { original: prior });
      await transaction(client, owner, 'expense', 99000000, 0, { currency: 'USD' });
      const payment = await transaction(client, owner, 'expense', 10000, 0);
      await client.query(
        `insert into public.obligation_payments(user_id,obligation_id,transaction_id,paid_at,amount_minor,payment_case,allocation_intent)
         values($1,$2,$3,now(),10000,'full','current')`,
        [owner, obligation, payment],
      );
      await client.query(
        "update public.obligation_schedule_items set paid_minor=10000,status='paid' where obligation_id=$1",
        [obligation],
      );
    });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: {
        availableMinor: 273000,
        paceMinor: 7000,
        todaySpendingMinor: 0,
        forecastMinor: 203000,
        openingThresholdMinor: 24000,
        status: 'green',
      },
    });
  });

  it('counts complete zero-activity days and excludes first partial day, stale dates and old clients', async () => {
    const { owner } = await seed({ purchases: [30000, 0, 0] });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: { paceMinor: 10000, paceNumeratorMinor: 30000, completedDays: 3 },
    });
    const newCycle = await seed({ observed: 2, purchases: [30000, 0] });
    await expect(read(newCycle.owner)).resolves.toMatchObject({
      cycleForecast: {
        forecastMinor: null,
        completedDays: 2,
        unavailableReason: 'insufficient-history',
      },
    });
    await expect(read(owner, { asOf: '2000-01-01' })).resolves.toMatchObject({
      cycleForecast: { forecastMinor: null, unavailableReason: 'inconsistent-scope' },
    });
    expect(await read(owner, { includeCycleForecast: 'false' })).not.toHaveProperty(
      'cycleForecast',
    );
    await expect(
      repository.withApiTransaction(
        { userId: newCycle.owner, sessionId: 'forecast-session', factorAgeSeconds: 0 },
        (client) => client.query('select private.read_cycle_forecast($1,$2,$2,$2)', [owner, today]),
      ),
    ).rejects.toThrow();
  });

  it('uses the final day and matches verified salary amounts rather than the expected salary', async () => {
    const { owner } = await seed({ opening: 23000, days: 1 });
    await write(async (client) => {
      await transaction(client, owner, 'expense', 8000, 0);
      const future = await transaction(client, owner, 'income', 999000, 0);
      await client.query(
        "update public.transactions set occurred_at=now()+interval '2 minutes' where id=$1",
        [future],
      );
    });
    const result = await read(owner);
    expect(result).toMatchObject({
      salary: {
        expectedMinor: '600000',
        actualIncomeMinor: '77000',
        actualExpenseMinor: '62000',
        reservedObligationMinor: '0',
      },
      cycleForecast: {
        forecastMinor: 5000,
        availableMinor: 15000,
        todaySpendingMinor: 8000,
        remainingDays: 1,
        openingThresholdMinor: 23000,
        status: 'yellow',
      },
    });
  });

  it('counts an expense at exact local midnight once and uses its actual opening visibility', async () => {
    const preexisting = await seed();
    const backdated = await seed();
    await write(async (client) => {
      const preexistingExpense = await transaction(client, preexisting.owner, 'expense', 10000, 0);
      await client.query(
        'delete from private.cycle_forecast_opening_changes where user_id=$1 and row_id=$2',
        [preexisting.owner, preexistingExpense],
      );
      await transaction(client, backdated.owner, 'expense', 10000, 0);
    });
    await expect(read(preexisting.owner)).resolves.toMatchObject({
      cycleForecast: {
        forecastMinor: 60000,
        availableMinor: 230000,
        todaySpendingMinor: 10000,
        openingThresholdMinor: 23000,
      },
    });
    await expect(read(backdated.owner)).resolves.toMatchObject({
      cycleForecast: {
        forecastMinor: 60000,
        availableMinor: 230000,
        todaySpendingMinor: 10000,
        openingThresholdMinor: 24000,
      },
    });
  });

  it('returns the threshold-clamped zero balance as yellow and treats expired horizons as unavailable', async () => {
    const zero = await seed({ opening: 0, purchases: [0, 0, 0], reserved: 1 });
    await expect(read(zero.owner)).resolves.toMatchObject({
      cycleForecast: { forecastMinor: 0, status: 'yellow', openingThresholdMinor: 0 },
    });
    const expired = await seed({ days: 0 });
    await expect(read(expired.owner)).resolves.toMatchObject({
      cycleForecast: { forecastMinor: null, status: null, unavailableReason: 'invalid-horizon' },
    });
  });

  it('grants neither runtime role direct access to opening evidence', async () => {
    const readGrants = (
      await activeClient().query<{
        api_read: boolean;
        worker_read: boolean;
        worker_execute: boolean;
        anon_execute: boolean;
      }>(
        `select
         has_table_privilege('masarifi_api','private.cycle_forecast_opening_changes','SELECT') api_read,
         has_table_privilege('masarifi_worker','private.cycle_forecast_opening_changes','SELECT') worker_read,
         has_function_privilege('masarifi_worker','private.read_cycle_forecast(text,date,date,date)','EXECUTE') worker_execute,
         has_function_privilege('anon','private.read_cycle_forecast(text,date,date,date)','EXECUTE') anon_execute`,
      )
    ).rows[0];
    expect(readGrants).toEqual({
      api_read: false,
      worker_read: false,
      worker_execute: false,
      anon_execute: false,
    });
  });

  it('returns no currency or status without an active salary profile', async () => {
    const owner = `forecast_no_salary_${randomUUID()}`;
    await write(async (client) => {
      await client.query("insert into public.profiles(id,status) values($1,'active')", [owner]);
    });
    await expect(read(owner)).resolves.toMatchObject({
      salary: null,
      cycleForecast: {
        currencyCode: null,
        forecastMinor: null,
        status: null,
        unavailableReason: 'no-current-cycle',
      },
    });
  });

  it.each([
    ['weekly', 3],
    ['biweekly', 10],
    ['custom', 16],
  ])(
    'uses the confirmed %s cycle and cadence fallback when the next receipt is missing',
    async (frequency, days) => {
      const { owner } = await seed();
      await write(async (client) => {
        await client.query(
          `update public.salary_profiles set frequency=$2,
           expected_day=case when $2='custom' then null else 5 end,
           custom_interval_days=case when $2='custom' then 20 else null end
         where user_id=$1`,
          [owner, frequency],
        );
        await client.query(
          "delete from public.salary_receipts where user_id=$1 and status='expected'",
          [owner],
        );
        await client.query('delete from private.cycle_forecast_opening_changes where user_id=$1', [
          owner,
        ]);
      });
      await expect(read(owner)).resolves.toMatchObject({
        salary: { actualIncomeMinor: '294000', actualExpenseMinor: '54000' },
        cycleForecast: {
          remainingDays: days,
          forecastMinor: 240000 - 18000 * days,
          unavailableReason: null,
        },
      });
    },
  );

  it('withholds only colour when opening-day evidence is unavailable', async () => {
    const { owner } = await seed();
    await write(async (client) => {
      await client.query('update private.cycle_forecast_opening_coverage set started_at=now()');
    });
    try {
      await expect(read(owner)).resolves.toMatchObject({
        cycleForecast: {
          forecastMinor: 60000,
          openingThresholdMinor: null,
          status: null,
          unavailableReason: 'opening-unavailable',
        },
      });
    } finally {
      await write(async (client) => {
        await client.query(
          "update private.cycle_forecast_opening_coverage set started_at=now()-interval '2 days'",
        );
      });
    }
  });

  it('rounds total projected spending once at half a minor unit', async () => {
    const { owner } = await seed({
      opening: 200,
      purchases: [1, 0, 0],
      observed: 3,
      days: 5,
      partialFirstDay: false,
    });
    await expect(read(owner)).resolves.toMatchObject({
      cycleForecast: {
        forecastMinor: 198,
        paceNumeratorMinor: 1,
        paceMinor: 0,
        openingThresholdMinor: 40,
      },
    });
    const half = await seed({ opening: 200, purchases: [1, 0, 0, 0], observed: 4, days: 2 });
    await expect(read(half.owner)).resolves.toMatchObject({
      cycleForecast: {
        forecastMinor: 199,
        paceNumeratorMinor: 1,
        paceMinor: 0,
        openingThresholdMinor: 100,
      },
    });
  });
});
