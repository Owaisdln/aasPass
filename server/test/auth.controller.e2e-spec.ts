
import {
  INestApplication,
  ValidationPipe,
  UnauthorizedException,
} from '@nestjs/common';

import { APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ThrottlerGuard,
  ThrottlerModule,
} from '@nestjs/throttler';

import request from 'supertest';

import { AuthController } from '../src/modules/auth/controllers/auth.controller';
import { AuthService } from '../src/modules/auth/services/auth.service';
import { SupabaseAuthGuard } from '../src/modules/auth/guards/supabase-auth.guard';
import { CurrentUser } from '../src/common/identity/current-user.model';
import { UserStatus } from '@prisma/client';

describe('AuthController HTTP E2E', () => {
  let app: INestApplication;

  const authenticatedUser = new CurrentUser(
    'user-123',
    'customer@example.com',
    null,
    'role-customer',
    'CUSTOMER',
    ['store.read'],
    UserStatus.ACTIVE,
    'session-123',
  );

  const authServiceMock = {
    listDemoUsers: jest.fn(),
    createDemoSession: jest.fn(),
    authenticate: jest.fn(),
  };

  beforeAll(async () => {
    authServiceMock.listDemoUsers.mockResolvedValue([
      {
        id: 'demo-user-1',
        email: 'customer@aaspass.test',
        roleCode: 'CUSTOMER',
      },
    ]);

    authServiceMock.createDemoSession.mockResolvedValue({
      accessToken: 'demo-access-token',
      expiresIn: 43200,
    });

    authServiceMock.authenticate.mockResolvedValue(
      authenticatedUser,
    );

    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        imports: [
          ThrottlerModule.forRoot([
            {
              name: 'default',
              ttl: 60_000,
              limit: 300,
            },
          ]),
        ],

        controllers: [AuthController],

        providers: [
          {
            provide: AuthService,
            useValue: authServiceMock,
          },
          SupabaseAuthGuard,
          {
            provide: APP_GUARD,
            useClass: ThrottlerGuard,
          },
        ],
      }).compile();

    app = moduleFixture.createNestApplication();

    // Isolated test-only proxy configuration.
    // This allows the rate-limit test to use a separate test IP.
    app.getHttpAdapter().getInstance().set('trust proxy', true);

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: false,
      }),
    );

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();

    authServiceMock.listDemoUsers.mockResolvedValue([
      {
        id: 'demo-user-1',
        email: 'customer@aaspass.test',
        roleCode: 'CUSTOMER',
      },
    ]);

    authServiceMock.createDemoSession.mockResolvedValue({
      accessToken: 'demo-access-token',
      expiresIn: 43200,
    });

    authServiceMock.authenticate.mockResolvedValue(
      authenticatedUser,
    );
  });

  describe('GET /auth/demo-users', () => {
    it('allows public access without an authorization header', async () => {
      await request(app.getHttpServer())
        .get('/auth/demo-users')
        .expect(200);

      expect(
        authServiceMock.listDemoUsers,
      ).toHaveBeenCalledTimes(1);
    });

    it('returns demo accounts from the service', async () => {
      const response = await request(app.getHttpServer())
        .get('/auth/demo-users')
        .expect(200);

      expect(response.body).toEqual([
        {
          id: 'demo-user-1',
          email: 'customer@aaspass.test',
          roleCode: 'CUSTOMER',
        },
      ]);
    });
  });

  describe('POST /auth/demo-login', () => {
    it('allows public demo login with a valid email', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/demo-login')
        .send({
          email: 'customer@aaspass.test',
        })
        .expect(201);

      expect(response.body).toEqual({
        accessToken: 'demo-access-token',
        expiresIn: 43200,
      });

      expect(
        authServiceMock.createDemoSession,
      ).toHaveBeenCalledWith('customer@aaspass.test');
    });

    it('rejects an invalid email with HTTP 400', async () => {
      await request(app.getHttpServer())
        .post('/auth/demo-login')
        .send({
          email: 'invalid-email',
        })
        .expect(400);

      expect(
        authServiceMock.createDemoSession,
      ).not.toHaveBeenCalled();
    });

    it('rejects a missing email with HTTP 400', async () => {
      await request(app.getHttpServer())
        .post('/auth/demo-login')
        .send({})
        .expect(400);

      expect(
        authServiceMock.createDemoSession,
      ).not.toHaveBeenCalled();
    });

    it('rejects a non-string email with HTTP 400', async () => {
      await request(app.getHttpServer())
        .post('/auth/demo-login')
        .send({
          email: 12345,
        })
        .expect(400);
    });

    it('strips unknown request properties through whitelist validation', async () => {
      await request(app.getHttpServer())
        .post('/auth/demo-login')
        .send({
          email: 'customer@aaspass.test',
          unexpectedField: 'should-be-removed',
        })
        .expect(201);

      expect(
        authServiceMock.createDemoSession,
      ).toHaveBeenCalledWith('customer@aaspass.test');
    });
  });

  describe('GET /auth/me', () => {
    it('rejects requests without an authorization header', async () => {
      await request(app.getHttpServer())
        .get('/auth/me')
        .expect(401);

      expect(
        authServiceMock.authenticate,
      ).not.toHaveBeenCalled();
    });

    it('rejects an invalid authorization scheme', async () => {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Basic invalid-token')
        .expect(401);

      expect(
        authServiceMock.authenticate,
      ).not.toHaveBeenCalled();
    });

    it('rejects an empty bearer token', async () => {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer ')
        .expect(401);
    });

    it('authenticates a valid bearer token', async () => {
      const response = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer valid-test-token')
        .expect(200);

      expect(
        authServiceMock.authenticate,
      ).toHaveBeenCalledWith(
        'valid-test-token',
        expect.objectContaining({
          ipAddress: expect.any(String),
        }),
      );

      expect(response.body).toMatchObject({
        id: 'user-123',
        email: 'customer@example.com',
        roleCode: 'CUSTOMER',
        permissions: ['store.read'],
        sessionId: 'session-123',
      });
    });

    it('returns HTTP 401 when the authentication service rejects a token', async () => {
      authServiceMock.authenticate.mockRejectedValue(
        new UnauthorizedException('Invalid access token'),
      );

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer invalid-test-token')
        .expect(401);
    });

    it('does not expose protected user information after failed authentication', async () => {
      authServiceMock.authenticate.mockRejectedValue(
        new UnauthorizedException(),
      );

      const response = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer invalid-test-token')
        .expect(401);

      expect(response.body).not.toHaveProperty('email');
      expect(response.body).not.toHaveProperty('permissions');
    });
  });

  describe('HTTP rate limiting', () => {
    it('limits demo-user requests to 30 per minute', async () => {
      const isolatedTestIp = '198.51.100.25';

      for (let index = 0; index < 30; index++) {
        await request(app.getHttpServer())
          .get('/auth/demo-users')
          .set('X-Forwarded-For', isolatedTestIp)
          .expect(200);
      }

      await request(app.getHttpServer())
        .get('/auth/demo-users')
        .set('X-Forwarded-For', isolatedTestIp)
        .expect(429);
    });
  });
});
