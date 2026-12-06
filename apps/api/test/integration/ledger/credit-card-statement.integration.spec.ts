import { randomUUID } from 'node:crypto';

import { LedgerRepository } from '../../../src/ledger/ledger.repository';
import { createLivePool, describeLiveDatabase, fixtureOwnerQuery } from '../../live-database';

const now = new Date('2026-09-08T09:00:00.000Z');
const beforeCutoff = '2026-09-05T20:59:59.999Z';
const cutoff = '2026-09-05T21:00:00.000Z';
const afterCutoff = '2026-09-07T08:00:00.000Z';

describeLiveDatabase('credit card statement', () => {
  const pool = createLivePool();
  const repository = new LedgerRepository(pool);
  const owner = { userId: `t1_${randomUUID()}`, sessionId: 'statement-test', factorAgeSeconds: 0 };
  const other = { ...owner, userId: `t1_${randomUUID()}` };
  const bank = randomUUID();
  const emptyCard = randomUUID();
  const newCard = randomUUID();
  const card = randomUUID();
  const correctionsCard = randomUUID();
  const longHistoryCard = randomUUID();
  const missingTermsCard = randomUUID();
  const dstCard = randomUUID();
  const feeCard = randomUUID();

  beforeAll(async () => {
    await pool.withClient(async (client) => {
      await client.query('begin');
      try {
        await client.query('set local role masarifi_migration');
        await client.query(
          "insert into public.profiles(id,status,timezone) values($1,'active','Asia/Riyadh'),($2,'active','America/New_York')",
          [owner.userId, other.userId],
        );
        await client.query(
          "insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day) values($1,$2,'DST card','credit_card','SAR','2026-06-01',1,1)",
          [dstCard, other.userId],
        );
        await client.query(
          "insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day) values($1,$2,'Card fee fixture','credit_card','SAR','2026-06-01',5,28)",
          [feeCard, owner.userId],
        );
        await client.query(
          `insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day,credit_limit_minor)
           values($1,$8,'Bank','bank','SAR','2026-06-01',null,null,null),
                 ($2,$8,'Card','credit_card','SAR','2026-06-01',5,28,1000000),
                 ($3,$8,'Empty card','credit_card','SAR','2026-06-01',5,3,null),
                 ($4,$8,'New card','credit_card','SAR','2026-09-04',5,5,null),
                 ($5,$8,'Corrections','credit_card','SAR','2026-06-01',5,5,null),
                 ($6,$8,'Long card history','credit_card','SAR','2026-06-01',5,28,300000),
                 ($7,$8,'Missing terms','credit_card','SAR','2026-06-01',5,null,null)`,
          [
            bank,
            card,
            emptyCard,
            newCard,
            correctionsCard,
            longHistoryCard,
            missingTermsCard,
            owner.userId,
          ],
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    });
  });
  afterAll(() => pool.onModuleDestroy());

  async function mutate(
    operation: string,
    scope: string,
    command: Record<string, unknown>,
  ): Promise<{ transaction: { transaction: { id: string; version: number } } }> {
    return (await repository.mutate({
      operation,
      scope,
      principal: owner,
      command,
      idempotencyKey: randomUUID(),
      requestId: 'statement-test',
      status: 201,
    })) as Awaited<ReturnType<typeof mutate>>;
  }

  async function expense(amountMinor: number, occurredAt: string, accountId = card) {
    return mutate('createTransaction', 'ledger.transaction.create', {
      kind: 'expense',
      amountMinor,
      currency: 'SAR',
      accountId,
      categoryId: null,
      title: 'Card purchase',
      paymentMethod: null,
      merchant: null,
      note: null,
      occurredAt,
      source: 'manual',
      externalRef: null,
    });
  }

  async function repay(
    amountMinor: number,
    occurredAt = afterCutoff,
    feeMinor = 0,
    destinationAccountId = card,
    feeAccountId = bank,
  ) {
    return mutate('transfer', 'ledger.transfer.create', {
      sourceAccountId: bank,
      destinationAccountId,
      amountMinor,
      currency: 'SAR',
      feeMinor,
      feeAccountId,
      occurredAt,
      title: 'Card repayment',
      note: null,
    });
  }

  const statement = (id = card, when = now) =>
    repository.getCreditCardStatement(owner, id, 'statement-test', when);

  it('replaces an unsent five-day reminder with the selected three-day reminder only once', async () => {
    const id = randomUUID();
    await pool.query(
      "insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day,reminder_lead_days) values($1,$2,'Rescheduled','credit_card','SAR','2026-06-01',5,2,5)",
      [id, owner.userId],
    );
    await expense(60000, beforeCutoff, id);
    const enqueue = (day: string) =>
      pool.query('select private.enqueue_credit_card_due_reminders($1::timestamptz,1000)', [day]);
    await enqueue('2026-09-27T08:00Z');
    await pool.query('update public.accounts set reminder_lead_days=3 where id=$1', [id]);
    await enqueue('2026-09-29T08:00Z');
    await enqueue('2026-09-29T08:00Z');
    const notifications = await pool.query<{ id: string; day: string }>(
      `with inserted as (
        insert into public.notification_events(source_event_id,user_id,type,title,body_safe)
        select id,$2,event_type,'Reminder','Statement' from private.outbox_events
        where aggregate_id=$1 and event_type='account.credit_card_payment_due'
        returning id,source_event_id)
       select n.id,o.payload->>'scheduledDay' as day from inserted n
       join private.outbox_events o on o.id=n.source_event_id order by day`,
      [id, owner.userId],
    );
    expect(notifications.rows.map((r) => r.day)).toEqual(['2026-09-27', '2026-09-29']);
    const eligibility = (channel: string) =>
      pool.query<{ eligible: boolean }>(
        `select eligible from unnest($1::uuid[]) with ordinality n(id,seq)
         cross join lateral private.statement_reminder_delivery_at(n.id,$2,$3,'2026-09-29T08:00Z')
         order by seq`,
        [notifications.rows.map((r) => r.id), owner.userId, channel],
      );
    expect((await eligibility('push')).rows.map((r) => r.eligible)).toEqual([false, true]);
    await pool.query(
      `insert into private.notification_deliveries(event_id,user_id,channel,provider,status,delivered_at)
       values($1,$2,'push','expo','delivered',now())`,
      [notifications.rows[0]?.id, owner.userId],
    );
    expect((await eligibility('push')).rows.map((r) => r.eligible)).toEqual([false, false]);
    expect((await eligibility('in_app')).rows.map((r) => r.eligible)).toEqual([false, true]);
    const visible = async (userId: string) =>
      (
        await fixtureOwnerQuery<{ visible: boolean }>(
          pool,
          userId,
          'select private.financial_reminder_inbox_visible(id) as visible from unnest($1::uuid[]) with ordinality n(id,seq) order by seq',
          [notifications.rows.map((row) => row.id)],
        )
      ).rows.map((row) => row.visible);
    expect(await visible(owner.userId)).toEqual([false, true]);
    expect(await visible(other.userId)).toEqual([false, false]);
    await pool.query(
      `insert into private.notification_deliveries(event_id,user_id,channel,provider,status,delivered_at)
       values($1,$2,'in_app','database','delivered',now())`,
      [notifications.rows[0]?.id, owner.userId],
    );
    expect(await visible(owner.userId)).toEqual([true, false]);
  });

  it.each([
    [5, '2026-09-27'],
    [3, '2026-09-29'],
    [0, '2026-10-02'],
  ] as const)(
    'enqueues the unpaid October statement once at lead %i and preserves its identity',
    async (lead, reminderDay) => {
      const id = randomUUID();
      await pool.withClient(async (client) => {
        await client.query(
          "insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day,reminder_lead_days) values($1,$2,'Reminder','credit_card','SAR' ,'2026-06-01',5,2,$3)",
          [id, owner.userId, lead],
        );
      });
      await expense(60000, beforeCutoff, id);
      await repay(20000, afterCutoff, 0, id);
      const when = new Date(reminderDay + 'T08:00:00Z');
      await pool.withClient(async (client) => {
        const enqueue = () =>
          client.query('select private.enqueue_credit_card_due_reminders($1::timestamptz,1000)', [
            when,
          ]);
        await enqueue();
        await enqueue();
        const result = await client.query<{ payload: unknown }>(
          "select payload from private.outbox_events where aggregate_id=$1 and event_type='account.credit_card_payment_due'",
          [id],
        );
        expect(result.rows.map(({ payload }) => payload)).toEqual([
          expect.objectContaining({
            remainingMinor: '40000',
            dueDate: '2026-10-02',
            closingDate: '2026-09-05',
          }),
        ]);
      });
      await repay(40000, '2026-10-02T12:00:00Z', 0, id);
      await expense(1000, '2026-10-06T08:00:00Z', id);
      await expect(
        repository.getCreditCardStatement(
          owner,
          id,
          'old-reminder',
          new Date('2026-10-08T08:00:00Z'),
          '2026-09-05',
        ),
      ).resolves.toMatchObject({
        statement: { remainingDueMinor: 0, dueDate: '2026-10-02' },
      });
    },
  );
  it.each([
    [20, 22, 3, '2026-09-19', '2026-09-20', '2026-09-22'],
    [28, 1, 5, '2026-09-26', '2026-09-28', '2026-10-01'],
  ] as const)(
    'waits until the statement closing on day %i is available before its day %i reminder',
    async (closingDay, dueDay, leadDays, nominalDay, closingDate, dueDate) => {
      const id = randomUUID();
      const notificationId = randomUUID();
      await pool.query(
        `insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day,reminder_lead_days)
         values($1,$2,'Short statement','credit_card','SAR','2026-06-01',$3,$4,$5)`,
        [id, owner.userId, closingDay, dueDay, leadDays],
      );
      await expense(60000, beforeCutoff, id);
      const enqueue = (at: string) =>
        pool.query('select private.enqueue_credit_card_due_reminders($1::timestamptz,1000)', [at]);
      const events = () =>
        pool.query<{ id: string; payload: unknown }>(
          "select id,payload from private.outbox_events where aggregate_id=$1 and event_type='account.credit_card_payment_due'",
          [id],
        );
      const beforeClose = closingDate + 'T20:59:59.999Z';
      const firstAvailable = closingDate + 'T21:00:00Z'; // Local midnight in Riyadh.
      await enqueue(nominalDay + 'T09:00:00Z');
      await enqueue(beforeClose);
      expect((await events()).rows).toEqual([]);
      await enqueue(firstAvailable);
      await enqueue(firstAvailable);
      const reminders = (await events()).rows;
      expect(reminders).toHaveLength(1);
      expect(typeof reminders[0]?.id).toBe('string');
      expect(reminders[0]?.payload).toMatchObject({
        closingDate,
        dueDate,
        remainingMinor: '60000',
      });
      await pool.query(
        `insert into public.notification_events(id,source_event_id,user_id,type,title,body_safe)
         values($1,$2,$3,'account.credit_card_payment_due','Payment reminder','Review statement')`,
        [notificationId, reminders[0]?.id, owner.userId],
      );
      const eligible = async (at: string) =>
        (
          await pool.query<{ eligible: boolean }>(
            "select eligible from private.statement_reminder_delivery_at($1,$2,'in_app',$3::timestamptz)",
            [notificationId, owner.userId, at],
          )
        ).rows[0]?.eligible;
      expect(await eligible(beforeClose)).toBe(false);
      expect(await eligible(firstAvailable)).toBe(true);
      expect(await eligible(dueDate + 'T08:00:00Z')).toBe(false);
      await repay(60000, firstAvailable, 0, id);
      expect(await eligible(firstAvailable)).toBe(false);
    },
  );

  it('preserves an issued closing period after term changes and bounds both pages to its original dates', async () => {
    const id = randomUUID();
    await pool.query(
      `insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day,reminder_lead_days)
       values($1,$2,'Historical reminder','credit_card','SAR','2026-06-01',5,28,0)`,
      [id, owner.userId],
    );
    await expense(900, beforeCutoff, id);
    await expense(200, cutoff, id);
    await expense(1000, '2026-10-05T21:00:00.000Z', id);
    await pool.query(
      "select private.enqueue_credit_card_due_reminders('2026-09-28T08:00:00Z',1000)",
    );
    await pool.query('update public.accounts set statement_day=18,payment_due_day=22 where id=$1', [
      id,
    ]);
    const horizon = new Date('2026-12-01T00:00:00.000Z');
    const closingDate = '2026-09-05';
    const read = (date: string) =>
      repository.getCreditCardStatement(owner, id, 'issued', horizon, date);
    await expect(read(closingDate)).resolves.toMatchObject({
      statement: {
        closingDate,
        periodStartInclusive: '2026-08-05T21:00:00.000Z',
        periodEndExclusive: cutoff,
        dueDate: '2026-09-28',
        nextClosingDate: '2026-10-05',
        closingDebtMinor: 900,
        newCyclePurchasesMinor: 200,
      },
    });
    for (const invalidDate of ['2026-12-18', '2026-11-17', '2026-10-18'])
      await expect(read(invalidDate)).rejects.toMatchObject({ status: 404 });
    await expect(read('2026-11-18')).resolves.toMatchObject({
      statement: { closingDate: '2026-11-18' },
    });
    const filters = { accountId: id, asOf: horizon.toISOString(), closingDate };
    await expect(
      repository.listTransactions(owner, { ...filters, from: '2026-08-05T21:00:00.000Z' }),
    ).resolves.toMatchObject({ items: [{ statementSignedMinor: -900 }] });
    await expect(
      repository.listTransactions(owner, { ...filters, from: cutoff }),
    ).resolves.toMatchObject({ items: [{ statementSignedMinor: -200 }] });
    await expect(
      repository.listTransactions(owner, { ...filters, from: beforeCutoff }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      repository.listTransactions(other, { ...filters, from: cutoff }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('keeps unissued historical closing dates unavailable regardless of the requested ledger horizon', async () => {
    const id = randomUUID();
    await pool.query(
      `insert into public.accounts(id,user_id,name,type,currency_code,created_at,statement_day,payment_due_day)
       values($1,$2,'Unissued period','credit_card','SAR','2010-01-01',5,28)`,
      [id, owner.userId],
    );
    await expect(
      repository.listTransactions(owner, {
        accountId: id,
        closingDate: '2012-10-05',
        from: '2012-09-05T21:00:00.000Z',
        asOf: '2012-10-06T12:00:00.000Z',
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('distinguishes established empty, incomplete history, unsupported type, and foreign ownership', async () => {
    await expect(statement(emptyCard)).resolves.toMatchObject({
      status: 'available',
      reason: null,
      signedConfirmedMinor: 0,
      estimatedAvailableMinor: null,
      statement: { dueDate: '2026-10-03', remainingDueMinor: 0 },
    });
    await expect(statement(newCard)).resolves.toMatchObject({
      status: 'incomplete',
      reason: 'insufficient_history',
      signedConfirmedMinor: 0,
      statement: null,
    });
    await expect(statement(bank)).resolves.toMatchObject({
      status: 'unavailable',
      reason: 'unsupported_account_type',
      statement: null,
    });
    await expect(statement(missingTermsCard)).resolves.toMatchObject({
      status: 'unavailable',
      reason: 'missing_terms',
      debtMinor: 0,
      statement: null,
    });
    await expect(
      repository.getCreditCardStatement(other, card, 'statement-test', now),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('splits the exact cutoff and applies only the recorded incoming amount up to closing debt', async () => {
    await expense(320000, beforeCutoff);
    await expense(80000, cutoff);
    await expect(statement(card, new Date(beforeCutoff))).resolves.toMatchObject({
      signedConfirmedMinor: -320000,
      statement: { closingDate: '2026-08-05' },
    });
    await expect(statement()).resolves.toMatchObject({
      signedConfirmedMinor: -400000,
      debtMinor: 400000,
      creditBalanceMinor: 0,
      estimatedAvailableMinor: 600000,
      statement: {
        closingDate: '2026-09-05',
        periodStartInclusive: '2026-08-05T21:00:00.000Z',
        periodEndExclusive: cutoff,
        dueDate: '2026-09-28',
        closingDebtMinor: 320000,
        newCyclePurchasesMinor: 80000,
        remainingDueMinor: 320000,
      },
    });
    await repay(100, afterCutoff, 5);
    await expect(statement()).resolves.toMatchObject({
      signedConfirmedMinor: -399900,
      statement: { repaymentsAppliedMinor: 100, remainingDueMinor: 319900 },
    });
    await repay(419900);
    await expect(statement()).resolves.toMatchObject({
      signedConfirmedMinor: 20000,
      debtMinor: 0,
      creditBalanceMinor: 20000,
      estimatedAvailableMinor: 1020000,
      statement: {
        repaymentsAppliedMinor: 320000,
        remainingDueMinor: 0,
        newCyclePurchasesMinor: 80000,
      },
    });
  });

  it('changes statement at local midnight after a daylight-saving transition', async () => {
    const read = (at: string) =>
      repository.getCreditCardStatement(other, dstCard, 'statement-test', new Date(at));
    await expect(read('2026-11-02T04:59:59.999Z')).resolves.toMatchObject({
      timeZone: 'America/New_York',
      refreshAfter: '2026-11-02T05:00:00.000Z',
      statement: { closingDate: '2026-10-01' },
    });
    await expect(read('2026-11-02T05:00:00.000Z')).resolves.toMatchObject({
      timeZone: 'America/New_York',
      refreshAfter: '2026-12-02T05:00:00.000Z',
      statement: {
        closingDate: '2026-11-01',
        periodStartInclusive: '2026-10-02T04:00:00.000Z',
        periodEndExclusive: '2026-11-02T05:00:00.000Z',
        dueDate: '2026-12-01',
      },
    });
  });

  it('allocates incoming principal and shows a destination fee separately from the net effect', async () => {
    await expense(320000, beforeCutoff, feeCard);
    const payment = (await repay(10000, afterCutoff, 500, feeCard, feeCard)).transaction
      .transaction;
    await expect(statement(feeCard)).resolves.toMatchObject({
      signedConfirmedMinor: -310500,
      statement: {
        repaymentsAppliedMinor: 10000,
        otherNewCycleDebitsMinor: 500,
        remainingDueMinor: 310000,
      },
    });
    const zeroNet = (await repay(100, afterCutoff, 100, feeCard, feeCard)).transaction.transaction;
    await expect(statement(feeCard)).resolves.toMatchObject({
      signedConfirmedMinor: -310500,
      statement: {
        repaymentsAppliedMinor: 10100,
        otherNewCycleDebitsMinor: 600,
        remainingDueMinor: 309900,
      },
    });
    const page = await repository.listTransactions(owner, {
      accountId: feeCard,
      from: cutoff,
      asOf: now.toISOString(),
    });
    expect(page.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: payment.id, statementSignedMinor: 9500 }),
        expect.objectContaining({
          id: zeroNet.id,
          statementSignedMinor: 0,
          accountIds: [bank, feeCard].sort(),
        }),
      ]),
    );
  });

  it('separates prior refunds, cancels backdated reversals after their original, and exposes one next refresh', async () => {
    const openingPurchase = (await expense(320000, beforeCutoff, correctionsCard)).transaction
      .transaction;
    const nextPurchase = (await expense(80000, cutoff, correctionsCard)).transaction.transaction;
    await mutate('refundTransaction', 'ledger.transaction.refund', {
      transactionId: openingPurchase.id,
      expectedVersion: openingPurchase.version,
      amountMinor: 50000,
      accountId: correctionsCard,
      occurredAt: afterCutoff,
      reason: 'Prior cycle refund',
    });
    const payment = (await repay(100000, afterCutoff, 0, correctionsCard)).transaction.transaction;
    const reversal = (
      await mutate('reverseTransaction', 'ledger.transaction.reverse', {
        transactionId: payment.id,
        expectedVersion: payment.version,
        occurredAt: beforeCutoff,
        reason: 'Cancel repayment',
      })
    ).transaction.transaction;
    const future = '2026-09-08T09:01:00.000500Z';
    const firstVisibleMillisecond = '2026-09-08T09:01:00.001Z';
    await repay(100, future, 0, correctionsCard);
    const available = await statement(correctionsCard);
    expect(available).toMatchObject({
      signedConfirmedMinor: -350000,
      refreshAfter: firstVisibleMillisecond,
      statement: {
        closingDebtMinor: 320000,
        repaymentsAppliedMinor: 0,
        otherCreditsAppliedMinor: 50000,
        remainingDueMinor: 270000,
        dueDate: '2026-10-05',
        newCyclePurchasesMinor: 80000,
        newCycleRefundsMinor: 0,
        otherNewCycleDebitsMinor: 0,
      },
    });
    await expect(
      statement(correctionsCard, new Date('2026-09-08T09:01:00.000Z')),
    ).resolves.toMatchObject({
      signedConfirmedMinor: -350000,
      refreshAfter: firstVisibleMillisecond,
    });
    await expect(
      statement(correctionsCard, new Date(firstVisibleMillisecond)),
    ).resolves.toMatchObject({
      signedConfirmedMinor: -349900,
      statement: { repaymentsAppliedMinor: 100, remainingDueMinor: 269900 },
    });
    const previousPage = await repository.listTransactions(owner, {
      accountId: correctionsCard,
      from: '2026-08-05T21:00:00.000Z',
      asOf: now.toISOString(),
      before: cutoff,
    });
    expect(previousPage).toMatchObject({
      items: [{ id: openingPurchase.id, occurredAt: beforeCutoff, statementSignedMinor: -320000 }],
      ledgerVersion: available.ledgerVersion,
    });
    const nextPage = await repository.listTransactions(owner, {
      accountId: correctionsCard,
      from: cutoff,
      asOf: now.toISOString(),
    });
    expect(nextPage.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: nextPurchase.id, statementSignedMinor: -80000 }),
        expect.objectContaining({
          id: reversal.id,
          occurredAt: afterCutoff,
          statementSignedMinor: -100000,
        }),
      ]),
    );
    expect(nextPage.ledgerVersion).toBe(available.ledgerVersion);
    expect(nextPage.items).toHaveLength(4);
    await expect(
      repository.listTransactions(owner, {
        accountId: correctionsCard,
        from: '2026-09-09T00:00:00.000Z',
        asOf: now.toISOString(),
      }),
    ).resolves.toMatchObject({ items: [], ledgerVersion: available.ledgerVersion });
    await expect(
      repository.listTransactions(other, {
        accountId: correctionsCard,
        from: cutoff,
        asOf: now.toISOString(),
      }),
    ).resolves.toMatchObject({ items: [] });

    const currentRefund = (
      await mutate('refundTransaction', 'ledger.transaction.refund', {
        transactionId: nextPurchase.id,
        expectedVersion: nextPurchase.version,
        amountMinor: 5000,
        accountId: correctionsCard,
        occurredAt: beforeCutoff,
        reason: 'Backdated next-cycle refund',
      })
    ).transaction.transaction;
    await expect(statement(correctionsCard)).resolves.toMatchObject({
      signedConfirmedMinor: -345000,
      statement: {
        closingDebtMinor: 320000,
        newCycleRefundsMinor: 5000,
        remainingDueMinor: 265000,
      },
    });
    await mutate('reverseTransaction', 'ledger.transaction.reverse', {
      transactionId: currentRefund.id,
      expectedVersion: currentRefund.version,
      occurredAt: beforeCutoff,
      reason: 'Cancel backdated refund',
    });
    await expect(statement(correctionsCard)).resolves.toMatchObject({
      signedConfirmedMinor: -350000,
      statement: { closingDebtMinor: 320000, newCycleRefundsMinor: 0, remainingDueMinor: 270000 },
    });
  });

  it('retains older carryover while paging only the effective window and ignoring pending postings', async () => {
    await pool.withClient(async (client) => {
      await client.query('begin');
      try {
        await client.query('set local role masarifi_migration');
        await client.query("select set_config('masarifi.ledger_command','on',true)");
        await client.query(
          `with fixture as (
            select n, '2026-09-04T08:00:00Z'::timestamptz + n*interval '1 minute' stamp,
              case when n=1 then 321000 else 1 end amount,
              case when n=131 then 'pending' else 'confirmed' end state
            from generate_series(1,131) fixture(n)
            union all
            select n, '2026-07-04T08:00:00Z'::timestamptz + n*interval '1 minute', 50, 'confirmed'
            from generate_series(1,1000) old(n)
          ), inserted as (
            insert into public.transactions(user_id,kind,status,amount_minor,currency_code,title,occurred_at)
              select $1,'expense',state,amount,'SAR','Bulk purchase',stamp from fixture
              returning id,amount_minor,occurred_at,status
          )
          select private.ledger_apply_posting(id,$2,-amount_minor,status,'source',occurred_at,700)
          from inserted`,
          [owner.userId, longHistoryCard],
        );
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        throw error;
      }
    });
    const estimate = await statement(longHistoryCard);
    expect(estimate).toMatchObject({
      signedConfirmedMinor: -371129,
      debtMinor: 371129,
      estimatedAvailableMinor: 0,
      overLimitMinor: 71129,
      statement: {
        signedCarryoverMinor: -50000,
        closingDebtMinor: 371129,
        remainingDueMinor: 371129,
      },
    });
    const filters = {
      accountId: longHistoryCard,
      from: '2026-08-05T21:00:00.000Z',
      asOf: now.toISOString(),
      before: cutoff,
      limit: 100,
    };
    const first = await repository.listTransactions(owner, filters);
    expect(first.items).toHaveLength(100);
    const second = await repository.listTransactions(owner, {
      ...filters,
      cursor: first.nextCursor,
    });
    expect(second.items).toHaveLength(30);
    expect(second.nextCursor).toBeNull();
    expect(second.ledgerVersion).toBe(estimate.ledgerVersion);
  });

  it('uses the effective revised occurrence and ignores deleted effects until restored', async () => {
    const purchase = (await expense(420000, beforeCutoff, emptyCard)).transaction.transaction;
    await expect(statement(emptyCard)).resolves.toMatchObject({
      statement: { closingDebtMinor: 420000, newCyclePurchasesMinor: 0 },
    });
    const revision = (
      await mutate('reviseTransaction', 'ledger.transaction.revise', {
        transactionId: purchase.id,
        expectedVersion: purchase.version,
        reason: 'Correct dated purchase',
        patch: { amountMinor: 320000, occurredAt: cutoff },
      })
    ).transaction.transaction;
    await expect(statement(emptyCard)).resolves.toMatchObject({
      signedConfirmedMinor: -320000,
      statement: { closingDebtMinor: 0, repaymentsAppliedMinor: 0, newCyclePurchasesMinor: 320000 },
    });
    await mutate('deleteTransaction', 'ledger.transaction.delete', {
      transactionId: purchase.id,
      expectedVersion: revision.version,
      reason: 'Delete test purchase',
    });
    await expect(statement(emptyCard)).resolves.toMatchObject({
      signedConfirmedMinor: 0,
      statement: { newCyclePurchasesMinor: 0 },
    });
    await mutate('restoreTransaction', 'ledger.transaction.restore', {
      transactionId: purchase.id,
      expectedVersion: revision.version + 1,
    });
    await expect(statement(emptyCard)).resolves.toMatchObject({
      signedConfirmedMinor: -320000,
      statement: { newCyclePurchasesMinor: 320000 },
    });
  });
});
