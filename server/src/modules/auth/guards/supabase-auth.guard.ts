
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { AuthService } from '../services/auth.service';

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
  ) {}

  async canActivate(
    context: ExecutionContext,
  ): Promise<boolean> {
    const request = context.switchToHttp().getRequest();

    const authorization: unknown =
      request.headers?.authorization;

    if (authorization === undefined || authorization === null) {
      throw new UnauthorizedException(
        'Authorization header is missing.',
      );
    }

    if (typeof authorization !== 'string') {
      throw new UnauthorizedException(
        'Invalid authorization header.',
      );
    }

    if (!authorization.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Invalid authorization header.',
      );
    }

    const accessToken = authorization.substring(7);

    if (!accessToken.trim()) {
      throw new UnauthorizedException(
        'Access token is missing.',
      );
    }

    const userAgent = request.headers['user-agent'];

    request.user = await this.authService.authenticate(
      accessToken,
      {
        ...(typeof userAgent === 'string'
          ? { userAgent }
          : {}),
        ...(request.ip
          ? { ipAddress: String(request.ip) }
          : {}),
      },
    );

    return true;
  }
}
