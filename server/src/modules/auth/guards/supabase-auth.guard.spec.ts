
import {
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

import { AuthService } from '../services/auth.service';
import { SupabaseAuthGuard } from './supabase-auth.guard';

interface TestRequest {
  headers: Record<string, unknown>;
  ip?: string;
  user?: unknown;
}

function createContext(request: TestRequest): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('SupabaseAuthGuard', () => {
  let authService: {
    authenticate: jest.Mock;
  };
  let guard: SupabaseAuthGuard;

  const currentUser = {
    id: 'user-1',
    email: 'customer@aaspass.test',
    roleCode: 'CUSTOMER',
  };

  beforeEach(() => {
    authService = {
      authenticate: jest.fn().mockResolvedValue(currentUser),
    };

    guard = new SupabaseAuthGuard(
      authService as unknown as AuthService,
    );
  });

  it('rejects requests without an authorization header', async () => {
    const context = createContext({
      headers: {},
    });

    await expect(guard.canActivate(context)).rejects.toThrow(
      'Authorization header is missing.',
    );

    expect(authService.authenticate).not.toHaveBeenCalled();
  });

  it('rejects authorization headers without the Bearer scheme', async () => {
    const context = createContext({
      headers: {
        authorization: 'Basic some-token',
      },
    });

    await expect(guard.canActivate(context)).rejects.toThrow(
      'Invalid authorization header.',
    );

    expect(authService.authenticate).not.toHaveBeenCalled();
  });

  it('rejects an empty Bearer token', async () => {
    const context = createContext({
      headers: {
        authorization: 'Bearer ',
      },
    });

    await expect(guard.canActivate(context)).rejects.toThrow(
      'Access token is missing.',
    );

    expect(authService.authenticate).not.toHaveBeenCalled();
  });

  it('rejects a non-string authorization header', async () => {
    const context = createContext({
      headers: {
        authorization: ['Bearer token'],
      },
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    expect(authService.authenticate).not.toHaveBeenCalled();
  });

  it('passes the Bearer token to AuthService', async () => {
    const context = createContext({
      headers: {
        authorization: 'Bearer valid-access-token',
      },
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(authService.authenticate).toHaveBeenCalledWith(
      'valid-access-token',
      {},
    );
  });

  it('passes user-agent and IP address to AuthService', async () => {
    const context = createContext({
      headers: {
        authorization: 'Bearer valid-access-token',
        'user-agent': 'okhttp/4.12.0',
      },
      ip: '10.0.2.2',
    });

    await guard.canActivate(context);

    expect(authService.authenticate).toHaveBeenCalledWith(
      'valid-access-token',
      {
        userAgent: 'okhttp/4.12.0',
        ipAddress: '10.0.2.2',
      },
    );
  });

  it('does not pass a non-string user-agent to AuthService', async () => {
    const context = createContext({
      headers: {
        authorization: 'Bearer valid-access-token',
        'user-agent': ['unexpected'],
      },
      ip: '127.0.0.1',
    });

    await guard.canActivate(context);

    expect(authService.authenticate).toHaveBeenCalledWith(
      'valid-access-token',
      {
        ipAddress: '127.0.0.1',
      },
    );
  });

  it('attaches the authenticated user to the request', async () => {
    const request: TestRequest = {
      headers: {
        authorization: 'Bearer valid-access-token',
      },
    };

    await guard.canActivate(createContext(request));

    expect(request.user).toBe(currentUser);
  });

  it('rejects the request when AuthService rejects the token', async () => {
    authService.authenticate.mockRejectedValue(
      new UnauthorizedException('Invalid or expired token.'),
    );

    const context = createContext({
      headers: {
        authorization: 'Bearer invalid-token',
      },
    });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('does not attach a user when authentication fails', async () => {
    authService.authenticate.mockRejectedValue(
      new UnauthorizedException('Invalid or expired token.'),
    );

    const request: TestRequest = {
      headers: {
        authorization: 'Bearer invalid-token',
      },
    };

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(request.user).toBeUndefined();
  });
});
