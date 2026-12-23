
import { UnauthorizedException } from '@nestjs/common';
import { DeviceType, Prisma, UserStatus } from '@prisma/client';

import { AuthService, readSupabaseSessionId } from './auth.service';

const SESSION_ID = '11111111-2222-4333-8444-555555555555';
const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OTHER_USER_ID = '99999999-8888-4777-8666-555555555555';

const VERIFIED_PHONE = '+919876543210';
const PHONE_CONFIRMED_AT = '2026-12-23T00:00:00.000Z';

/** Builds a JWT-shaped token. Supabase is responsible for signature validation. */
const token = (payload: object) =>
  `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

const appUser = (
  overrides: Partial<{
    status: UserStatus;
    deletedAt: Date | null;
  }> = {},
) => ({
  id: USER_ID,
  email: 'user@example.com',
  phone: VERIFIED_PHONE,
  phoneVerifiedAt: new Date(PHONE_CONFIRMED_AT),
  roleId: 'role-1',
  role: {
    code: 'CUSTOMER',
    isActive: true,
    rolePermissions: [],
  },
  status: UserStatus.ACTIVE,
  deletedAt: null,
  ...overrides,
});

const prismaUniqueError = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '7.8.0',
  });

function setup(user = appUser(), session: unknown = null) {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockResolvedValue(user),
    },
    userSession: {
      findUnique: jest.fn().mockResolvedValue(session),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
  };

  const supabase = {
    verifyAccessToken: jest.fn().mockResolvedValue({
      id: USER_ID,
      phone: VERIFIED_PHONE,
      phone_confirmed_at: PHONE_CONFIRMED_AT,
    }),
  };

  const service = new AuthService(
    prisma as never,
    supabase as never,
    {} as never,
    {} as never,
  );

  return { service, prisma, supabase };
}

describe('readSupabaseSessionId', () => {
  it('reads a UUID session_id claim', () => {
    expect(
      readSupabaseSessionId(token({ session_id: SESSION_ID })),
    ).toBe(SESSION_ID);
  });

  it('returns null for missing, non-UUID or malformed tokens', () => {
    expect(readSupabaseSessionId(token({}))).toBeNull();

    expect(
      readSupabaseSessionId(token({ session_id: 'not-a-uuid' })),
    ).toBeNull();

    expect(readSupabaseSessionId('garbage')).toBeNull();
  });
});

describe('AuthService.authenticate (Supabase tokens)', () => {
  it('rejects inactive and deleted accounts', async () => {
    const users = [
      appUser({ status: UserStatus.INACTIVE }),
      appUser({ status: UserStatus.PENDING_VERIFICATION }),
      appUser({ deletedAt: new Date() }),
    ];

    for (const user of users) {
      const { service } = setup(user);

      await expect(
        service.authenticate(token({ session_id: SESSION_ID })),
      ).rejects.toThrow('Your account is not active.');
    }
  });

  it('rejects blocked accounts', async () => {
    const { service, prisma } = setup(
      appUser({ status: UserStatus.BLOCKED }),
    );

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toThrow('Your account has been blocked.');

    expect(prisma.userSession.create).not.toHaveBeenCalled();
  });

  it('rejects invalid or expired Supabase access tokens', async () => {
    const { service, supabase, prisma } = setup();

    supabase.verifyAccessToken.mockRejectedValue(
      new UnauthorizedException('Invalid or expired token.'),
    );

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(supabase.verifyAccessToken).toHaveBeenCalledTimes(1);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.userSession.create).not.toHaveBeenCalled();
  });

  it('records a new session and exposes it on the current user', async () => {
    const { service, prisma } = setup();

    const current = await service.authenticate(
      token({ session_id: SESSION_ID }),
      {
        userAgent: 'okhttp/4.12.0',
        ipAddress: '10.0.2.2',
      },
    );

    expect(current.sessionId).toBe(SESSION_ID);

    expect(prisma.userSession.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: SESSION_ID,
        userId: USER_ID,
        deviceType: DeviceType.MOBILE,
        ipAddress: '10.0.2.2',
      }),
    });
  });

  it('rejects a revoked session', async () => {
    const { service } = setup(appUser(), {
      id: SESSION_ID,
      userId: USER_ID,
      revokedAt: new Date(),
      lastActivityAt: new Date(),
    });

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a session id that belongs to another user', async () => {
    const { service } = setup(appUser(), {
      id: SESSION_ID,
      userId: OTHER_USER_ID,
      revokedAt: null,
      lastActivityAt: new Date(),
    });

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('only refreshes last active when it is older than 5 minutes', async () => {
    const fresh = setup(appUser(), {
      id: SESSION_ID,
      userId: USER_ID,
      revokedAt: null,
      lastActivityAt: new Date(),
    });

    await fresh.service.authenticate(token({ session_id: SESSION_ID }));

    expect(fresh.prisma.userSession.update).not.toHaveBeenCalled();

    const stale = setup(appUser(), {
      id: SESSION_ID,
      userId: USER_ID,
      revokedAt: null,
      lastActivityAt: new Date(Date.now() - 10 * 60 * 1000),
    });

    await stale.service.authenticate(token({ session_id: SESSION_ID }));

    expect(stale.prisma.userSession.update).toHaveBeenCalledTimes(1);
  });
});

describe('AuthService session creation race conditions', () => {
  it('allows a race when the conflicting session belongs to the same active user', async () => {
    const { service, prisma } = setup();

    prisma.userSession.create.mockRejectedValue(prismaUniqueError());

    prisma.userSession.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: SESSION_ID,
        userId: USER_ID,
        revokedAt: null,
        lastActivityAt: new Date(),
      });

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).resolves.toMatchObject({
      sessionId: SESSION_ID,
    });

    expect(prisma.userSession.findUnique).toHaveBeenCalledTimes(2);
  });

  it('rejects a race when the conflicting session belongs to another user', async () => {
    const { service, prisma } = setup();

    prisma.userSession.create.mockRejectedValue(prismaUniqueError());

    prisma.userSession.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: SESSION_ID,
        userId: OTHER_USER_ID,
        revokedAt: null,
        lastActivityAt: new Date(),
      });

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a race when the conflicting session has been revoked', async () => {
    const { service, prisma } = setup();

    prisma.userSession.create.mockRejectedValue(prismaUniqueError());

    prisma.userSession.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: SESSION_ID,
        userId: USER_ID,
        revokedAt: new Date(),
        lastActivityAt: new Date(),
      });

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails safely when the conflicting session cannot be found', async () => {
    const { service, prisma } = setup();

    prisma.userSession.create.mockRejectedValue(prismaUniqueError());

    prisma.userSession.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toThrow(
      'Unable to validate this session. Please sign in again.',
    );
  });

  it('does not swallow Prisma errors other than P2002', async () => {
    const { service, prisma } = setup();
    const databaseError = new Error('Database unavailable');

    prisma.userSession.create.mockRejectedValue(databaseError);

    await expect(
      service.authenticate(token({ session_id: SESSION_ID })),
    ).rejects.toThrow('Database unavailable');

    expect(prisma.userSession.findUnique).toHaveBeenCalledTimes(1);
  });
});
