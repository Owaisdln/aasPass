
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { UserStatus } from '@prisma/client';

import { AuthService } from './auth.service';

const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

const demoUser = (overrides: Record<string, unknown> = {}) => ({
  id: USER_ID,
  email: 'customer@aaspass.test',
  firstName: 'Test',
  lastName: 'Customer',
  phone: null,
  roleId: 'role-1',
  status: UserStatus.ACTIVE,
  deletedAt: null,
  role: {
    code: 'CUSTOMER',
    isActive: true,
    rolePermissions: [],
  },
  ...overrides,
});

function setup() {
  const prisma = {
    user: {
      findMany: jest.fn().mockResolvedValue([demoUser()]),
      findFirst: jest.fn().mockResolvedValue({
        id: USER_ID,
        email: 'customer@aaspass.test',
      }),
    },
  };

  const jwtService = {
    signAsync: jest.fn().mockResolvedValue('signed-demo-jwt'),
    verifyAsync: jest.fn().mockResolvedValue({
      sub: USER_ID,
      demo: true,
    }),
  };

  const configService = {
    getOrThrow: jest.fn().mockReturnValue('test-service-role-key'),
  };

  const service = new AuthService(
    prisma as never,
    {} as never,
    jwtService as never,
    configService as never,
  );

  return { service, prisma, jwtService, configService };
}

describe('AuthService demo authentication', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
  });

  afterAll(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  describe('listDemoUsers', () => {
    it('returns active demo accounts', async () => {
      const { service, prisma } = setup();

      await expect(service.listDemoUsers()).resolves.toEqual([
        demoUser(),
      ]);

      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          email: { endsWith: '@aaspass.test' },
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
        },
        orderBy: [{ firstName: 'asc' }, { email: 'asc' }],
      });
    });

    it('does not expose demo accounts in production', async () => {
      process.env.NODE_ENV = 'production';

      const { service, prisma } = setup();

      await expect(service.listDemoUsers()).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });
  });

  describe('createDemoSession', () => {
    it('creates a signed demo session for an active demo account', async () => {
      const { service, prisma, jwtService, configService } = setup();

      const result = await service.createDemoSession(
        ' CUSTOMER@aaspass.test ',
      );

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          email: 'customer@aaspass.test',
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
        select: {
          id: true,
          email: true,
        },
      });

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        {
          sub: USER_ID,
          demo: true,
        },
        expect.objectContaining({
          issuer: 'aaspass-demo',
          audience: 'aaspass-api',
          expiresIn: '12h',
        }),
      );

      expect(configService.getOrThrow).toHaveBeenCalledWith(
        'supabase.serviceRoleKey',
      );

      expect(result).toEqual({
        access_token: 'demo.signed-demo-jwt',
        token_type: 'bearer',
        expires_in: 43200,
        user: {
          id: USER_ID,
          email: 'customer@aaspass.test',
        },
      });
    });

    it('rejects email addresses outside the demo domain', async () => {
      const { service, prisma, jwtService } = setup();

      await expect(
        service.createDemoSession('customer@example.com'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('rejects accounts that do not exist or are inactive', async () => {
      const { service, prisma, jwtService } = setup();

      prisma.user.findFirst.mockResolvedValue(null);

      await expect(
        service.createDemoSession('customer@aaspass.test'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('does not create demo sessions in production', async () => {
      process.env.NODE_ENV = 'production';

      const { service, prisma, jwtService } = setup();

      await expect(
        service.createDemoSession('customer@aaspass.test'),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });

  describe('authenticateDemoSession', () => {
    it('accepts a valid signed demo session', async () => {
      const { service, prisma, jwtService } = setup();

      prisma.user.findFirst.mockResolvedValue(demoUser());

      const current = await service.authenticate(
        'demo.signed-demo-jwt',
      );

      expect(jwtService.verifyAsync).toHaveBeenCalledWith(
        'signed-demo-jwt',
        expect.objectContaining({
          issuer: 'aaspass-demo',
          audience: 'aaspass-api',
        }),
      );

      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: {
          id: USER_ID,
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
        include: {
          role: {
            include: {
              rolePermissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
        },
      });

      expect(current.id).toBe(USER_ID);
      expect(current.roleCode).toBe('CUSTOMER');
    });

    it('rejects invalid or expired demo tokens', async () => {
      const { service, jwtService, prisma } = setup();

      jwtService.verifyAsync.mockRejectedValue(
        new Error('Invalid or expired token'),
      );

      await expect(
        service.authenticate('demo.invalid-token'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });

    it('rejects tokens without the required demo claim', async () => {
      const { service, jwtService, prisma } = setup();

      jwtService.verifyAsync.mockResolvedValue({
        sub: USER_ID,
        demo: false,
      });

      await expect(
        service.authenticate('demo.signed-demo-jwt'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });

    it('rejects demo sessions for accounts that are no longer active', async () => {
      const { service, prisma } = setup();

      prisma.user.findFirst.mockResolvedValue(null);

      await expect(
        service.authenticate('demo.signed-demo-jwt'),
      ).rejects.toThrow('Demo account is no longer active.');
    });

    it('rejects demo sessions when the associated role is inactive', async () => {
      const { service, prisma } = setup();

      prisma.user.findFirst.mockResolvedValue(
        demoUser({
          role: {
            code: 'CUSTOMER',
            isActive: false,
            rolePermissions: [],
          },
        }),
      );

      await expect(
        service.authenticate('demo.signed-demo-jwt'),
      ).rejects.toThrow('Demo account is no longer active.');
    });

    it('does not authenticate demo sessions in production', async () => {
      process.env.NODE_ENV = 'production';

      const { service, jwtService, prisma } = setup();

      await expect(
        service.authenticate('demo.signed-demo-jwt'),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
      expect(prisma.user.findFirst).not.toHaveBeenCalled();
    });
  });
});
