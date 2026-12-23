
import {
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import type { User as SupabaseUser } from '@supabase/supabase-js';

import { AuthService } from './auth.service';

const SUPABASE_USER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CUSTOMER_ROLE_ID = '11111111-2222-4333-8444-555555555555';
const VERIFIED_PHONE = '+919876543210';
const PHONE_CONFIRMED_AT = '2026-12-23T00:00:00.000Z';

const supabaseUser = (
  overrides: Partial<SupabaseUser> = {},
): SupabaseUser =>
  ({
    id: SUPABASE_USER_ID,
    email: 'newuser@example.com',
    phone: VERIFIED_PHONE,
    phone_confirmed_at: PHONE_CONFIRMED_AT,
    email_confirmed_at: null,
    user_metadata: {
      first_name: 'Mohd',
      last_name: 'Khan',
    },
    ...overrides,
  }) as SupabaseUser;

const createdApplicationUser = () => ({
  id: SUPABASE_USER_ID,
  email: 'newuser@example.com',
  phone: VERIFIED_PHONE,
  phoneVerifiedAt: new Date(PHONE_CONFIRMED_AT),
  roleId: CUSTOMER_ROLE_ID,
  status: UserStatus.ACTIVE,
  deletedAt: null,
  role: {
    code: 'CUSTOMER',
    isActive: true,
    rolePermissions: [
      {
        permission: {
          code: 'catalog.read',
        },
      },
    ],
  },
});

const prismaUniqueError = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '7.8.0',
  });

function setup() {
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue(createdApplicationUser()),
      update: jest.fn().mockResolvedValue(createdApplicationUser()),
    },
    role: {
      findFirst: jest.fn().mockResolvedValue({
        id: CUSTOMER_ROLE_ID,
        code: 'CUSTOMER',
        isActive: true,
        rolePermissions: [
          {
            permission: {
              code: 'catalog.read',
            },
          },
        ],
      }),
    },
    userSession: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
  };

  const supabase = {
    verifyAccessToken: jest.fn().mockResolvedValue(supabaseUser()),
  };

  const service = new AuthService(
    prisma as never,
    supabase as never,
    {} as never,
    {} as never,
  );

  return { service, prisma, supabase };
}

describe('AuthService first-time user provisioning', () => {
  it('creates an application user when no user exists', async () => {
    const { service, prisma } = setup();

    await service.authenticate('valid-supabase-token');

    expect(prisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: SUPABASE_USER_ID },
      }),
    );

    expect(prisma.role.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          code: 'CUSTOMER',
          isActive: true,
        },
      }),
    );

    expect(prisma.user.create).toHaveBeenCalledTimes(1);
  });

  it('assigns the CUSTOMER role to a newly provisioned user', async () => {
    const { service, prisma } = setup();

    await service.authenticate('valid-supabase-token');

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: SUPABASE_USER_ID,
          roleId: CUSTOMER_ROLE_ID,
          status: UserStatus.ACTIVE,
          phone: VERIFIED_PHONE,
          phoneVerifiedAt: new Date(PHONE_CONFIRMED_AT),
        }),
      }),
    );
  });

  it('copies email and verified phone from Supabase', async () => {
    const { service, prisma } = setup();

    await service.authenticate('valid-supabase-token');

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'newuser@example.com',
          phone: VERIFIED_PHONE,
          phoneVerifiedAt: new Date(PHONE_CONFIRMED_AT),
        }),
      }),
    );
  });

  it('supports snake_case name metadata', async () => {
    const { service, prisma } = setup();

    await service.authenticate('valid-supabase-token');

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          firstName: 'Mohd',
          lastName: 'Khan',
        }),
      }),
    );
  });

  it('supports camelCase name metadata', async () => {
    const { service, prisma, supabase } = setup();

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        user_metadata: {
          firstName: 'Owais',
          lastName: 'Khan',
        },
      } as Partial<SupabaseUser>),
    );

    await service.authenticate('valid-supabase-token');

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          firstName: 'Owais',
          lastName: 'Khan',
        }),
      }),
    );
  });

  it('uses empty strings when name metadata is missing', async () => {
    const { service, prisma, supabase } = setup();

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        user_metadata: {},
      } as Partial<SupabaseUser>),
    );

    await service.authenticate('valid-supabase-token');

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          firstName: '',
          lastName: '',
        }),
      }),
    );
  });

  it('allows an unverified email when the customer phone is verified', async () => {
    const { service, prisma, supabase } = setup();

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        email_confirmed_at: null,
      }),
    );

    await expect(
      service.authenticate('valid-supabase-token'),
    ).resolves.toMatchObject({
      roleCode: 'CUSTOMER',
      phone: VERIFIED_PHONE,
    });

    expect(prisma.user.create).toHaveBeenCalledTimes(1);
  });

  it('rejects provisioning when the Supabase phone is missing', async () => {
    const { service, prisma, supabase } = setup();

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        phone: null,
        phone_confirmed_at: null,
      }),
    );

    await expect(
      service.authenticate('valid-supabase-token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(prisma.role.findFirst).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('rejects provisioning when the Supabase phone is not verified', async () => {
    const { service, prisma, supabase } = setup();

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        phone: VERIFIED_PHONE,
        phone_confirmed_at: null,
      }),
    );

    await expect(
      service.authenticate('valid-supabase-token'),
    ).rejects.toThrow('Phone number verification is required.');

    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('rejects an invalid phone confirmation timestamp', async () => {
    const { service, prisma, supabase } = setup();

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        phone_confirmed_at: 'invalid-date',
      }),
    );

    await expect(
      service.authenticate('valid-supabase-token'),
    ).rejects.toThrow('Phone verification could not be validated.');

    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('throws when the active CUSTOMER role does not exist', async () => {
    const { service, prisma } = setup();

    prisma.role.findFirst.mockResolvedValue(null);

    await expect(
      service.authenticate('valid-supabase-token'),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('does not create a duplicate application user when one already exists', async () => {
    const { service, prisma } = setup();

    prisma.user.findUnique.mockResolvedValue(
      createdApplicationUser(),
    );

    await service.authenticate('valid-supabase-token');

    expect(prisma.role.findFirst).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('returns the provisioned user with the assigned role and permissions', async () => {
    const { service } = setup();

    const currentUser = await service.authenticate(
      'valid-supabase-token',
    );

    expect(currentUser).toMatchObject({
      id: SUPABASE_USER_ID,
      email: 'newuser@example.com',
      phone: VERIFIED_PHONE,
      roleId: CUSTOMER_ROLE_ID,
      roleCode: 'CUSTOMER',
      permissions: ['catalog.read'],
      status: UserStatus.ACTIVE,
    });
  });
});

describe('AuthService existing customer phone verification', () => {
  it('rejects an existing customer whose Supabase phone is unverified', async () => {
    const { service, prisma, supabase } = setup();

    prisma.user.findUnique.mockResolvedValue(
      createdApplicationUser(),
    );

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        phone_confirmed_at: null,
      }),
    );

    await expect(
      service.authenticate('valid-supabase-token'),
    ).rejects.toThrow('Phone number verification is required.');

    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('synchronizes a verified Supabase phone to an existing customer record', async () => {
    const { service, prisma } = setup();

    prisma.user.findUnique.mockResolvedValue({
      ...createdApplicationUser(),
      phone: null,
      phoneVerifiedAt: null,
    });

    await service.authenticate('valid-supabase-token');

    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: SUPABASE_USER_ID },
        data: {
          phone: VERIFIED_PHONE,
          phoneVerifiedAt: new Date(PHONE_CONFIRMED_AT),
        },
      }),
    );
  });

  it('rejects a phone number already associated with another account', async () => {
    const { service, prisma } = setup();

    prisma.user.findUnique.mockResolvedValue({
      ...createdApplicationUser(),
      phone: null,
      phoneVerifiedAt: null,
    });

    prisma.user.update.mockRejectedValue(prismaUniqueError());

    await expect(
      service.authenticate('valid-supabase-token'),
    ).rejects.toThrow(
      'This phone number is already associated with another account.',
    );
  });

  it('does not apply customer phone verification to an existing vendor account', async () => {
    const { service, prisma, supabase } = setup();

    prisma.user.findUnique.mockResolvedValue({
      ...createdApplicationUser(),
      phone: null,
      phoneVerifiedAt: null,
      roleId: 'vendor-role-id',
      role: {
        code: 'STORE_OWNER',
        isActive: true,
        rolePermissions: [],
      },
    });

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        phone: null,
        phone_confirmed_at: null,
      }),
    );

    await expect(
      service.authenticate('valid-supabase-token'),
    ).resolves.toMatchObject({
      roleCode: 'STORE_OWNER',
      phone: null,
    });

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('does not apply customer phone verification to an existing admin account', async () => {
    const { service, prisma, supabase } = setup();

    prisma.user.findUnique.mockResolvedValue({
      ...createdApplicationUser(),
      phone: null,
      phoneVerifiedAt: null,
      roleId: 'admin-role-id',
      role: {
        code: 'ADMIN',
        isActive: true,
        rolePermissions: [],
      },
    });

    supabase.verifyAccessToken.mockResolvedValue(
      supabaseUser({
        phone: null,
        phone_confirmed_at: null,
      }),
    );

    await expect(
      service.authenticate('valid-supabase-token'),
    ).resolves.toMatchObject({
      roleCode: 'ADMIN',
      phone: null,
    });

    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.create).not.toHaveBeenCalled();
  });
});
