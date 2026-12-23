
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserStatus } from '@prisma/client';

import { CurrentUser } from '../../../common/identity/current-user.model';

import { AUTHORIZATION_METADATA } from '../constants/metadata.constants';
import { AppRole } from '../constants/roles.constants';

import { RolesGuard } from './roles.guard';
import { PermissionsGuard } from './permissions.guard';
import { AnyPermissionGuard } from './any-permission.guard';
import { StoreOwnerOrAdminGuard } from './store-owner-or-admin.guard';

function createContext(user?: Partial<CurrentUser>): ExecutionContext {
  return {
    getHandler: jest.fn(),
    getClass: jest.fn(),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

function createUser(
  roleCode: string = AppRole.CUSTOMER,
  permissions: string[] = [],
): CurrentUser {
  return new CurrentUser(
    'user-1',
    'test@aaspass.test',
    null,
    'role-1',
    roleCode,
    permissions,
    UserStatus.ACTIVE,
    null,
  );
}

describe('Authorization Guards', () => {
  describe('RolesGuard', () => {
    let reflector: { getAllAndOverride: jest.Mock };
    let guard: RolesGuard;

    beforeEach(() => {
      reflector = {
        getAllAndOverride: jest.fn(),
      };
      guard = new RolesGuard(reflector as unknown as Reflector);
    });

    it('allows access when no roles are required', () => {
      reflector.getAllAndOverride.mockReturnValue(undefined);

      expect(guard.canActivate(createContext(createUser()))).toBe(true);
    });

    it('allows a user with a required role', () => {
      reflector.getAllAndOverride.mockReturnValue([
        AppRole.ADMIN,
        AppRole.CUSTOMER,
      ]);

      expect(guard.canActivate(createContext(createUser()))).toBe(true);
    });

    it('denies a user without a required role', () => {
      reflector.getAllAndOverride.mockReturnValue([AppRole.ADMIN]);

      expect(guard.canActivate(createContext(createUser()))).toBe(false);
    });
  });

  describe('PermissionsGuard', () => {
    let reflector: { getAllAndOverride: jest.Mock };
    let guard: PermissionsGuard;

    beforeEach(() => {
      reflector = {
        getAllAndOverride: jest.fn(),
      };
      guard = new PermissionsGuard(reflector as unknown as Reflector);
    });

    it('allows access when no permissions are required', () => {
      reflector.getAllAndOverride.mockReturnValue(undefined);

      expect(guard.canActivate(createContext(createUser()))).toBe(true);
    });

    it('requires every declared permission', () => {
      reflector.getAllAndOverride.mockReturnValue([
        'store:read',
        'store:update',
      ]);

      const user = createUser(AppRole.STORE_OWNER, [
        'store:read',
        'store:update',
      ]);

      expect(guard.canActivate(createContext(user))).toBe(true);
    });

    it('denies access when even one required permission is missing', () => {
      reflector.getAllAndOverride.mockReturnValue([
        'store:read',
        'store:update',
      ]);

      const user = createUser(AppRole.STORE_OWNER, ['store:read']);

      expect(guard.canActivate(createContext(user))).toBe(false);
    });
  });

  describe('AnyPermissionGuard', () => {
    let reflector: { getAllAndOverride: jest.Mock };
    let guard: AnyPermissionGuard;

    beforeEach(() => {
      reflector = {
        getAllAndOverride: jest.fn(),
      };
      guard = new AnyPermissionGuard(reflector as unknown as Reflector);
    });

    it('allows access when no permissions are required', () => {
      reflector.getAllAndOverride.mockReturnValue(undefined);

      expect(guard.canActivate(createContext(createUser()))).toBe(true);
    });

    it('allows access when at least one permission matches', () => {
      reflector.getAllAndOverride.mockReturnValue([
        'store:read',
        'store:update',
      ]);

      const user = createUser(AppRole.STORE_OWNER, ['store:read']);

      expect(guard.canActivate(createContext(user))).toBe(true);
    });

    it('denies access when no permissions match', () => {
      reflector.getAllAndOverride.mockReturnValue([
        'store:read',
        'store:update',
      ]);

      const user = createUser(AppRole.STORE_OWNER, ['store:delete']);

      expect(guard.canActivate(createContext(user))).toBe(false);
    });
  });

  describe('StoreOwnerOrAdminGuard', () => {
    let prisma: {
      store: {
        findFirst: jest.Mock;
      };
    };
    let guard: StoreOwnerOrAdminGuard;

    beforeEach(() => {
      prisma = {
        store: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
      };

      guard = new StoreOwnerOrAdminGuard(prisma as never);
    });

    it('allows an admin without querying store ownership', async () => {
      const user = createUser(AppRole.ADMIN);

      await expect(
        guard.canActivate(createContext(user)),
      ).resolves.toBe(true);

      expect(prisma.store.findFirst).not.toHaveBeenCalled();
    });

    it('allows a user who owns an active store', async () => {
      const user = createUser(AppRole.CUSTOMER);

      prisma.store.findFirst.mockResolvedValue({ id: 'store-1' });

      await expect(
        guard.canActivate(createContext(user)),
      ).resolves.toBe(true);

      expect(prisma.store.findFirst).toHaveBeenCalledWith({
        where: {
          ownerId: user.id,
          deletedAt: null,
        },
        select: {
          id: true,
        },
      });
    });

    it('denies a customer who does not own a store', async () => {
      const user = createUser(AppRole.CUSTOMER);

      await expect(
        guard.canActivate(createContext(user)),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('denies requests without an authenticated user', async () => {
      await expect(
        guard.canActivate(createContext()),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
