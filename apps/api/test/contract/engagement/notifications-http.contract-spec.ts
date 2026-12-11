import { type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../../../src/app.module';
import { EngagementController } from '../../../src/engagement/engagement.controller';
import { EngagementRepository } from '../../../src/engagement/engagement.repository';
import { ENGAGEMENT_CUSTOMER_ROUTES } from '../../../src/engagement/engagement.routes';
import { EngagementService } from '../../../src/engagement/engagement.service';
import { SupportStorage } from '../../../src/engagement/support.storage';
import { ClerkAuthGuard, type ClerkPrincipalRequest } from '../../../src/identity/clerk-auth.guard';
import { generateOpenApi } from '../../../src/platform/http/openapi';
import { SecurityRepository } from '../../../src/security/security.repository';

describe('notification HTTP contract', () => {
  it('passes only canonical unread query booleans to the repository', async () => {
    const execute = jest
      .fn<
        ReturnType<EngagementRepository['execute']>,
        Parameters<EngagementRepository['execute']>
      >()
      .mockResolvedValue({ items: [], unreadCount: 0 });
    const module = await Test.createTestingModule({
      controllers: [EngagementController],
      providers: [
        EngagementService,
        { provide: EngagementRepository, useValue: { execute } },
        { provide: SupportStorage, useValue: {} },
        { provide: SecurityRepository, useValue: {} },
      ],
    })
      .overrideGuard(ClerkAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          context.switchToHttp().getRequest<ClerkPrincipalRequest>().clerkPrincipal = {
            userId: 'contract_owner',
            sessionId: 'contract_session',
            factorAgeSeconds: 30,
          };
          return true;
        },
      })
      .compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const client = request(app.getHttpServer() as Parameters<typeof request>[0]);
      await client.get('/api/v1/notifications?unread=true&limit=1').expect(200);
      await client.get('/api/v1/notifications?unread=false').expect(200);
      await client.get('/api/v1/notifications').expect(200);
      await client.get('/api/v1/notifications?unread=1').expect(400);
      await client.get('/api/v1/notifications?unread=true&unread=false').expect(400);

      expect(
        execute.mock.calls.map(([, { query }]) =>
          query && typeof query === 'object' && 'unread' in query ? query.unread : undefined,
        ),
      ).toEqual([true, false, undefined]);
      await client.get('/api/v1/notifications?category=transaction&type=transfer.created').expect(200);
      expect(execute).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          query: expect.objectContaining({ category: 'transaction', type: 'transfer.created' }),
        }),
      );
      await client.get('/api/v1/notifications?category=unsupported').expect(400);
    } finally {
      await app.close();
    }
  });

  it('registers the six customer notification operations', () => {
    expect(
      ENGAGEMENT_CUSTOMER_ROUTES.filter((route) => route.path.startsWith('notifications')).map(
        (route) => route.operation,
      ),
    ).toEqual([
      'listNotifications',
      'getNotificationPreferences',
      'replaceNotificationPreferences',
      'getNotification',
      'setNotificationRead',
      'actOnNotification',
    ]);
  });

  it('publishes owner routes in runtime OpenAPI', async () => {
    const app: INestApplication = (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication();
    await app.init();
    try {
      const paths = generateOpenApi(app).paths;
      expect(paths['/api/v1/notifications']?.get?.operationId).toBe('listNotifications');
      for (const path of ['/api/v1/notifications', '/api/v1/tracking/device/notifications']) {
        expect(paths[path]?.get?.parameters).toContainEqual(
          expect.objectContaining({
            name: 'category',
            in: 'query',
            required: false,
            schema: expect.objectContaining({ enum: ['transaction'] }),
          }),
        );
      }
      expect(paths['/api/v1/notifications/{notificationId}/actions']?.post?.operationId).toBe(
        'actOnNotification',
      );
      expect(paths['/api/v1/notifications/preferences']?.put?.operationId).toBe(
        'replaceNotificationPreferences',
      );
    } finally {
      await app.close();
    }
  });

  it('dispatches the actual preferences GET to the static route', async () => {
    const execute = jest.fn().mockResolvedValue({ items: [], version: 1 });
    const module = await Test.createTestingModule({
      controllers: [EngagementController],
      providers: [{ provide: EngagementService, useValue: { execute } }],
    })
      .overrideGuard(ClerkAuthGuard)
      .useValue({
        canActivate(context: ExecutionContext) {
          context.switchToHttp().getRequest<ClerkPrincipalRequest>().clerkPrincipal = {
            userId: 'contract_owner',
            sessionId: 'contract_session',
            factorAgeSeconds: 30,
          };
          return true;
        },
      })
      .compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .get('/api/v1/notifications/preferences')
        .expect(200);
      expect(execute).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'contract_owner' }),
        expect.objectContaining({ operation: 'getNotificationPreferences', params: {} }),
      );
    } finally {
      await app.close();
    }
  });
});
