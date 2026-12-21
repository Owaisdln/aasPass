import { UnauthorizedException } from '@nestjs/common';
import { DeviceType, Prisma, UserStatus } from '@prisma/client';

import { AuthService, readSupabaseSessionId } from './auth.service';

const SESSION_ID = '11111111-2222-4333-8444-555555555555';
const USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

/** Builds an unsigned JWT-shaped token; signature checks are Supabase's job. */
const token = (payload: object) =>
  `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

const appUser = (overrides: Partial<{ status: UserStatus; deletedAt: Date | null }> = {}) => ({
  id: USER_ID,
  email: 'user@example.com',
  phone: null,
  roleId: 'role-1',
  role: { code: 'CUSTOMER', rolePermissions: [] },
  status: UserStatus.ACTIVE,
  deletedAt: null,
  ...overrides,
});

function setup(user = appUser(), session: unknown = null) {
  const prisma = {
    user: { findUnique: jest.fn().mockResolvedValue(user) },
    userSession: {
      findUnique: jest.fn().mockResolvedValue(session),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const supabase = { verifyAccessToken: jest.fn().mockResolvedValue({ id: USER_ID }) };
  const service = new AuthService(prisma as never, supabase as never, {} as never, {} as never);
  return { service, prisma, supabase };
}

describe('readSupabaseSessionId', () => {
  it('reads a UUID session_id claim', () => {
    expect(readSupabaseSessionId(token({ session_id: SESSION_ID }))).toBe(SESSION_ID);
  });

  it('returns null for missing, non-UUID or malformed tokens', () => {
    expect(readSupabaseSessionId(token({}))).toBeNull();
    expect(readSupabaseSessionId(token({ session_id: 'not-a-uuid' }))).toBeNull();
    expect(readSupabaseSessionId('garbage')).toBeNull();
  });
});

describe('AuthService.authenticate (Supabase tokens)', () => {
  it('rejects inactive and deleted accounts', async () => {
    for (const user of [
      appUser({ status: UserStatus.INACTIVE }),
      appUser({ status: UserStatus.PENDING_VERIFICATION }),
      appUser({ deletedAt: new Date() }),
    ]) {
      const { service } = setup(user);
      await expect(service.authenticate(token({ session_id: SESSION_ID }))).rejects.toThrow(
        'Your account is not active.',
      );
    }
  });

  it('records a new session and exposes it on the current user', async () => {
    const { service, prisma } = setup();
    const current = await service.authenticate(token({ session_id: SESSION_ID }), {
      userAgent: 'okhttp/4.12.0',
      ipAddress: '10.0.2.2',
    });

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
    await expect(service.authenticate(token({ session_id: SESSION_ID }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("rejects a session id that belongs to another user", async () => {
    const { service } = setup(appUser(), {
      id: SESSION_ID,
      userId: 'someone-else',
      revokedAt: null,
      lastActivityAt: new Date(),
    });
    await expect(service.authenticate(token({ session_id: SESSION_ID }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('only refreshes "last active" when it is older than 5 minutes', async () => {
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

  it('tolerates two first requests of the same session racing to create it', async () => {
    const { service, prisma } = setup();
    prisma.userSession.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    await expect(service.authenticate(token({ session_id: SESSION_ID }))).resolves.toMatchObject({
      sessionId: SESSION_ID,
    });
  });
});
