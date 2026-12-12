import { randomUUID } from 'node:crypto';

import { OperationsJobRegistry } from '../../../src/operations/job-registry';
import { OperationsRepository } from '../../../src/operations/operations.repository';
import { OperationsWorker } from '../../../src/operations/operations.worker';
import type { PlatformConfigService } from '../../../src/platform/config/platform-config.service';
import { PlanningRepository } from '../../../src/planning/planning.repository';
import { PlanningWorker } from '../../../src/planning/planning.worker';
import { createLivePool, describeLiveDatabase } from '../../live-database';
import { planningOwnerQuery } from './planning.integration-harness';

// T12/T13: rent, subscriptions and one-time future payments added by themselves
// on their due day in the owner's time zone, once, with undo restoring the balance.
describeLiveDatabase('obligation auto-post live', () => {
  const pool = createLivePool();
  const worker = new PlanningWorker(new PlanningRepository(pool));
  const owner = `planning_auto_post_${randomUUID()}`;
  const accountId = randomUUID();
  const obligationId = randomUUID();
  const dueTodayId = randomUUID();
  const dueTomorrowId = randomUUID();

  const posted = async () =>
    (
      await pool.query<{ id: string; version: string; amount_minor: string; source: string }>(
        `select t.id,t.version::text,t.amount_minor::text,t.source from public.transactions t
         where t.user_id=$1 and t.kind='expense' and t.deleted_at is null and t.status='confirmed' order by t.created_at`,
        [owner],
      )
    ).rows;
  const balance = async () =>
    (
      await pool.query<{ confirmed: string }>(
        `select coalesce((select confirmed_minor from public.account_balances where account_id=$1),0)::text confirmed`,
        [accountId],
      )
    ).rows[0]?.confirmed;
  const item = async (id: string) =>
    (
      await pool.query<{ paid_minor: string; status: string }>(
        'select paid_minor::text,status from public.obligation_schedule_items where id=$1',
        [id],
      )
    ).rows[0];

  beforeAll(async () =>
    pool.withClient(async (client) => {
      await client.query('begin');
      await client.query('set local role masarifi_migration');
      await client.query(
        "insert into public.profiles(id,status,timezone) values($1,'active','Asia/Dubai')",
        [owner],
      );
      await client.query(
        "insert into public.accounts(id,user_id,name,type,currency_code) values($1,$2,'Rent account','bank','SAR')",
        [accountId, owner],
      );
      await client.query(
        `insert into public.obligations(id,user_id,name,direction,type,schedule_kind,currency_code,
           principal_minor,installment_amount_minor,frequency,expected_day,start_date,default_account_id,auto_post)
         values($1,$2,'Rent','payable','rent','open_ended','SAR',0,100,'monthly',1,current_date,$3,true)`,
        [obligationId, owner, accountId],
      );
      // Local midnight in Dubai today (already started) and tomorrow (not yet).
      await client.query(
        `insert into public.obligation_schedule_items(id,user_id,obligation_id,due_at,amount_minor,sequence_no)
         values
           ($1,$3,$4,(timezone('Asia/Dubai',clock_timestamp())::date)::timestamp at time zone 'Asia/Dubai',100,1),
           ($2,$3,$4,(timezone('Asia/Dubai',clock_timestamp())::date+1)::timestamp at time zone 'Asia/Dubai',100,2)`,
        [dueTodayId, dueTomorrowId, owner, obligationId],
      );
      await client.query('commit');
    }),
  );

  afterAll(async () => {
    await worker.stop();
    await pool.onModuleDestroy();
  });

  it('resumes a skipped claim once after its account is unarchived', async () => {
    const repository = new PlanningRepository(pool);
    const claim = (await repository.claimPlanning('planning.auto-payments.post')).find(
      (row) => row.resourceId === dueTodayId,
    );
    if (!claim) throw new Error('Auto-payment not claimed');
    await pool.query("update public.accounts set status='archived',deleted_at=now() where id=$1", [
      accountId,
    ]);
    await repository.executePlanningClaim('planning.auto-payments.post', claim);
    await worker.runJob('planning.auto-payments.post');
    expect(await posted()).toHaveLength(0);
    expect(await balance()).toBe('0');
    await pool.query("update public.accounts set status='active',deleted_at=null where id=$1", [
      accountId,
    ]);
    const jobKey = 'planning.auto-payments.post';
    const scheduled = await pool.query(
      'update private.scheduled_jobs set next_run_at=now() where job_key=$1 and enabled returning schedule',
      [jobKey],
    );
    expect(scheduled.rows).toEqual([
      { schedule: { kind: 'interval', everySeconds: 60, timezone: 'UTC' } },
    ]);
    const registry = new OperationsJobRegistry(
      { runJob: jest.fn() },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      worker,
    );
    const config = {
      get: (key: string) => (key === 'MASARIFI_OPERATIONS_JOB_KEYS' ? jobKey : undefined),
    };
    await new OperationsWorker(
      new OperationsRepository(pool),
      registry,
      config as PlatformConfigService,
    ).runOnce();
    expect(await posted()).toHaveLength(1);
    await worker.runJob('planning.auto-payments.post');

    const rows = await posted();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount_minor: '100', source: 'automatic' });
    expect(await balance()).toBe('-100');
    expect(await item(dueTodayId)).toMatchObject({ paid_minor: '100', status: 'paid' });
    expect(await item(dueTomorrowId)).toMatchObject({ paid_minor: '0' });
    const notified = await pool.query(
      "select 1 from private.outbox_events where aggregate_id=$1 and event_type='transaction.created'",
      [rows[0]?.id],
    );
    expect(notified.rowCount).toBe(1);
  });

  it('undo removes it, restores the balance and it is not added again', async () => {
    const [row] = await posted();
    const notification = await pool.query<{ id: string }>(
      `insert into public.notification_events(source_event_id,user_id,type,title,body_safe,data)
       select id,$2,event_type,'Payment','Payment recorded','{"actions":[{"key":"undo"}]}'::jsonb
       from private.outbox_events where aggregate_id=$1 and event_type='transaction.created' returning id`,
      [row?.id, owner],
    );
    const undo = () =>
      planningOwnerQuery(
        pool,
        owner,
        "select private.mark_notification($1,$2::uuid,1,true,true,'undo')",
        [owner, notification.rows[0]?.id],
      );
    await undo();
    await expect(undo()).rejects.toThrow('NOTIFICATION_STALE');
    expect(await balance()).toBe('0');
    expect(await item(dueTodayId)).toMatchObject({ paid_minor: '0' });

    await worker.runJob('planning.auto-payments.post');
    expect(await posted()).toHaveLength(0);
  });

  it('rechecks the local activation day after claiming an older item', async () => {
    const repository = new PlanningRepository(pool);
    const id = randomUUID();
    await pool.query(
      "update public.obligations set auto_post_since=now()-interval '3 days' where id=$1",
      [obligationId],
    );
    await pool.query(
      `insert into public.obligation_schedule_items(id,user_id,obligation_id,due_at,amount_minor,sequence_no)
      values($1,$2,$3,now()-interval '2 days',100,3)`,
      [id, owner, obligationId],
    );
    const claimed = await repository.claimPlanning('planning.auto-payments.post');
    const claim = claimed.find((row) => row.resourceId === id);
    if (!claim) throw new Error('Auto-payment not claimed');
    await pool.query('update public.obligations set auto_post=false where id=$1', [obligationId]);
    await pool.query('update public.obligations set auto_post=true where id=$1', [obligationId]);
    await repository.executePlanningClaim('planning.auto-payments.post', claim);
    expect(await item(id)).toMatchObject({ paid_minor: '0' });
    expect(await balance()).toBe('0');
  });

  it('stops when the obligation is paused', async () => {
    await pool.withClient(async (client) => {
      await client.query('begin');
      await client.query('set local role masarifi_migration');
      // The next item is now due, but the obligation is paused.
      await client.query(
        "update public.obligation_schedule_items set due_at=clock_timestamp()-interval '1 minute' where id=$1",
        [dueTomorrowId],
      );
      await client.query("update public.obligations set status='paused' where id=$1", [
        obligationId,
      ]);
      await client.query('commit');
    });
    await worker.runJob('planning.auto-payments.post');
    expect(await posted()).toHaveLength(0);
  });
});
