import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ClerkAuthGuard, type ClerkPrincipalRequest } from '../../../src/identity/clerk-auth.guard';
import { PlanningController } from '../../../src/planning/planning.controller';
import { PlanningService } from '../../../src/planning/planning.service';
import { PlanningRepository } from '../../../src/planning/planning.repository';
import { AdminAuthGuard } from '../../../src/security/admin-auth.guard';
import { EngagementRepository } from '../../../src/engagement/engagement.repository';
import { EngagementWorker } from '../../../src/engagement/engagement.worker';
import { createLivePool, describeLiveDatabase } from '../../live-database';

describeLiveDatabase('category alert HTTP and worker', () => {
  const pool = createLivePool();
  const owner = 'budget_alert_' + randomUUID();
  const other = 'budget_alert_other_' + randomUUID();
  const budget = randomUUID();
  const target = randomUUID();
  const donor = randomUUID();
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PlanningController],
      providers: [
        PlanningService,
        { provide: PlanningRepository, useValue: new PlanningRepository(pool) },
      ],
    })
      .overrideGuard(ClerkAuthGuard)
      .useValue({
        canActivate(ctx: ExecutionContext) {
          const req = ctx.switchToHttp().getRequest<ClerkPrincipalRequest>();
          req.clerkPrincipal = {
            userId: req.headers['x-test-owner'] === other ? other : owner,
            sessionId: 'test',
            factorAgeSeconds: 0,
          };
          return true;
        },
      })
      .overrideGuard(AdminAuthGuard)
      .useValue({ canActivate: () => false })
      .compile();
    app = module.createNestApplication();
    await app.init();
    await pool.query("insert into public.profiles(id,timezone) values($1,'UTC'),($2,'UTC')", [
      owner,
      other,
    ]);
    await pool.query(
      "insert into public.categories(id,user_id,kind,label_ar,label_en) values($1,$3,'expense','مطاعم','Food'),($2,$3,'expense','تسوق','Shopping')",
      [target, donor, owner],
    );
    await pool.query(
      "insert into public.budgets(id,user_id,name,currency_code,total_minor,period_start,period_end,status) values($1,$2,'Acceptance','SAR',340000,(now() at time zone 'UTC')::date-19,(now() at time zone 'UTC')::date+11,'active')",
      [budget, owner],
    );
    await pool.query(
      'insert into public.budget_categories(user_id,budget_id,category_id,limit_minor,rollover_minor) values($1,$2,$3,180000,1000),($1,$2,$4,160000,2000)',
      [owner, budget, target, donor],
    );
    await pool.query(
      "insert into public.transactions(user_id,category_id,kind,amount_minor,currency_code,title,occurred_at,status) values($1,$2,'expense',152000,'SAR','Food',now()-interval '1 day','confirmed'),($1,$3,'expense',64000,'SAR','Shopping',now()-interval '1 day','confirmed')",
      [owner, target, donor],
    );
  });
  afterAll(async () => {
    await app.close();
    await pool.onModuleDestroy();
  });

  it('checks threshold transitions, stale consent, available donor funds, rollover and expiry', async () => {
    const sql = readFileSync(resolve(__dirname, 'category-alert-fixture.sql'), 'utf8');
    await pool.withClient(async (client) => {
      try {
        await client.query(sql);
      } finally {
        await client.query('rollback');
      }
    });
  });

  it('forces RLS on private alert state and denies direct runtime access', async () => {
    const tables = ['private.budget_category_alerts', 'private.budget_alert_evaluations'];
    await request(app.getHttpServer() as Parameters<typeof request>[0])
      .get('/api/v1/budgets/' + budget + '/category-alerts')
      .expect(200);
    for (const table of tables) {
      const flags = await pool.query<{ enabled: boolean; forced: boolean }>(
        'select relrowsecurity enabled, relforcerowsecurity forced from pg_class where oid=$1::regclass',
        [table],
      );
      expect(flags.rows).toEqual([{ enabled: true, forced: true }]);
      for (const role of [
        'anon',
        'authenticated',
        'service_role',
        'masarifi_api',
        'masarifi_worker',
      ]) {
        const access = await pool.query<{ allowed: boolean }>(
          "select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') allowed",
          [role, table],
        );
        expect(access.rows).toEqual([{ allowed: false }]);
      }
    }
    // Even an accidental SELECT grant cannot bypass row isolation.
    await pool.withClient(async (client) => {
      await client.query('begin');
      try {
        await client.query(
          'insert into private.budget_alert_evaluations(budget_id,evaluated_at) values($1,now()) on conflict(budget_id) do nothing',
          [budget],
        );
        for (const table of tables) {
          const visible = await client.query<{ count: string }>(`select count(*) from ${table}`);
          expect(Number(visible.rows[0]?.count)).toBeGreaterThan(0);
        }
        await client.query(
          'grant select on private.budget_category_alerts,private.budget_alert_evaluations to masarifi_api',
        );
        await client.query('set local role masarifi_api');
        for (const table of tables) {
          const result = await client.query<{ count: string }>(`select count(*) from ${table}`);
          expect(result.rows[0]?.count).toBe('0');
        }
      } finally {
        await client.query('rollback');
      }
    });
  });

  it('generates once, respects channels and applies a repeated HTTP command once', async () => {
    const base = '/api/v1/budgets/' + budget;
    const http = request(app.getHttpServer() as Parameters<typeof request>[0]);
    await http
      .get(base + '/category-alerts')
      .set('x-test-owner', other)
      .expect(404);
    const read = await http.get(base + '/category-alerts').expect(200);
    const alert = (read.body as { alerts: { id: string; revision: string; amount: string }[] })
      .alerts[0];
    if (!alert) throw new Error('Expected a category alert');
    expect(alert.amount).toBe('30000');
    // Simulate the outbox publisher acknowledgement on the disposable database.
    await pool.query('update private.outbox_events set published_at=now() where aggregate_id=$1', [
      alert.id,
    ]);
    await pool.query(
      "update public.notification_preferences set enabled=false where user_id=$1 and channel='push' and event_type='planning.budget_category_threshold.v1'",
      [owner],
    );
    const config = { getRequired: () => 100 } as never;
    const worker = new EngagementWorker(
      new EngagementRepository(pool, config),
      {} as never,
      {} as never,
      config,
    );
    await worker.runJob('source.consume');
    const deliveries = await pool.query(
      `select d.channel,d.status,n.data->>'budgetId' budget,n.data->>'targetId' alert
      from public.notification_events n join private.notification_deliveries d on d.event_id=n.id
      where n.user_id=$1 order by d.channel`,
      [owner],
    );
    expect(deliveries.rows).toEqual([
      { channel: 'email', status: 'suppressed', budget, alert: alert.id },
      { channel: 'in_app', status: 'queued', budget, alert: alert.id },
      { channel: 'push', status: 'suppressed', budget, alert: alert.id },
    ]);
    const event = await pool.query<{ id: string }>(
      'select id from public.notification_events where user_id=$1 and type=$2',
      [owner, 'planning.budget_category_threshold.v1'],
    );
    const engagement = new EngagementRepository(pool, config);
    const eventId = event.rows[0]?.id;
    if (!eventId) throw new Error('Expected a notification event');
    expect(await engagement.budgetAlertDelivery(eventId, owner, 'push')).toMatchObject({
      eligible: false,
    });
    await pool.query(
      "update public.notification_preferences set enabled=true where user_id=$1 and channel='push' and event_type='planning.budget_category_threshold.v1'",
      [owner],
    );
    expect(await engagement.budgetAlertDelivery(eventId, owner, 'push')).toEqual({
      eligible: true,
      body: null,
    });
    await pool.query(
      `insert into public.user_preferences(user_id,privacy_settings) values($1,'{"hideBalances":false}') on conflict(user_id) do update set privacy_settings=excluded.privacy_settings`,
      [owner],
    );
    expect((await engagement.budgetAlertDelivery(eventId, owner, 'push'))?.body).toMatch(/80/);
    const apply = () =>
      http
        .post(base + '/alerts/' + alert.id + '/apply')
        .set('Idempotency-Key', 'apply-' + alert.id)
        .send({ revision: alert.revision });
    const first = await apply().expect(200);
    const retry = await apply().expect(200);
    expect(first.body).toEqual(retry.body);
    const after = await http.get(base + '/category-alerts').expect(200);
    expect((after.body as { items: unknown[] }).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ categoryId: target, spent: '152000', limit: '210000' }),
        expect.objectContaining({ categoryId: donor, spent: '64000', limit: '130000' }),
      ]),
    );
  });
});
