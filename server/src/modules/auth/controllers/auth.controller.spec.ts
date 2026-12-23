
import {
  BadRequestException,
  ValidationPipe,
} from '@nestjs/common';

import { AuthController } from './auth.controller';
import { AuthService } from '../services/auth.service';
import { DemoLoginDto } from '../dto/demo-login.dto';
import { CurrentUser } from '../../../common/identity/current-user.model';
import { UserStatus } from '@prisma/client';

describe('AuthController', () => {
  let controller: AuthController;

  let authService: {
    listDemoUsers: jest.Mock;
    createDemoSession: jest.Mock;
  };

  const demoUsers = [
    {
      id: 'demo-user-1',
      email: 'customer@aaspass.test',
      roleCode: 'CUSTOMER',
    },
    {
      id: 'demo-user-2',
      email: 'vendor@aaspass.test',
      roleCode: 'STORE_OWNER',
    },
  ];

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

  beforeEach(() => {
    authService = {
      listDemoUsers: jest.fn().mockResolvedValue(demoUsers),
      createDemoSession: jest.fn().mockResolvedValue({
        accessToken: 'demo-access-token',
        expiresIn: 43200,
      }),
    };

    controller = new AuthController(
      authService as unknown as AuthService,
    );
  });

  describe('listDemoUsers', () => {
    it('returns demo users from AuthService', async () => {
      await expect(controller.listDemoUsers()).resolves.toEqual(
        demoUsers,
      );

      expect(authService.listDemoUsers).toHaveBeenCalledTimes(1);
    });

    it('propagates errors from AuthService', async () => {
      authService.listDemoUsers.mockRejectedValue(
        new Error('Demo accounts unavailable'),
      );

      await expect(controller.listDemoUsers()).rejects.toThrow(
        'Demo accounts unavailable',
      );
    });
  });

  describe('loginDemo', () => {
    it('passes the supplied email to AuthService', async () => {
      const dto: DemoLoginDto = {
        email: 'customer@aaspass.test',
      };

      const result = await controller.loginDemo(dto);

      expect(authService.createDemoSession).toHaveBeenCalledWith(
        'customer@aaspass.test',
      );

      expect(result).toEqual({
        accessToken: 'demo-access-token',
        expiresIn: 43200,
      });
    });

    it('propagates errors from AuthService', async () => {
      authService.createDemoSession.mockRejectedValue(
        new Error('Demo login is disabled'),
      );

      await expect(
        controller.loginDemo({
          email: 'customer@aaspass.test',
        }),
      ).rejects.toThrow('Demo login is disabled');
    });
  });

  describe('getCurrentUser', () => {
    it('returns the authenticated user supplied by the decorator', () => {
      const result = controller.getCurrentUser(authenticatedUser);

      expect(result).toBe(authenticatedUser);
    });

    it('does not modify the authenticated user', () => {
      const result = controller.getCurrentUser(authenticatedUser);

      expect(result.id).toBe('user-123');
      expect(result.email).toBe('customer@example.com');
      expect(result.roleCode).toBe('CUSTOMER');
      expect(result.permissions).toEqual(['store.read']);
      expect(result.sessionId).toBe('session-123');
    });
  });

  describe('DemoLoginDto validation', () => {
    const validationPipe = new ValidationPipe({
      whitelist: true,
      transform: true,
    });

    async function validateDto(value: unknown) {
      return validationPipe.transform(value, {
        type: 'body',
        metatype: DemoLoginDto,
        data: '',
      });
    }

    it('accepts a valid email address', async () => {
      const result = await validateDto({
        email: 'customer@aaspass.test',
      });

      expect(result).toBeInstanceOf(DemoLoginDto);
      expect(result.email).toBe('customer@aaspass.test');
    });

    it('rejects an invalid email address', async () => {
      await expect(
        validateDto({
          email: 'not-an-email',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a missing email address', async () => {
      await expect(
        validateDto({}),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects a non-string email value', async () => {
      await expect(
        validateDto({
          email: 12345,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
