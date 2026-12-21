import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { DeviceType, Prisma, UserStatus } from '@prisma/client';
import { User } from '@supabase/supabase-js';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'node:crypto';

import { CurrentUser } from '../../../common/identity/current-user.model';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { SupabaseService } from '../../../infrastructure/supabase/supabase.service';

/** Request details used to label a login session (device, IP). */
export type RequestClientInfo = { userAgent?: string; ipAddress?: string };

const SESSION_TOUCH_MS = 5 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads the `session_id` claim from a Supabase access token. Only called
 * after Supabase has verified the token, so decoding without re-checking the
 * signature is safe here.
 */
export function readSupabaseSessionId(accessToken: string): string | null {
  try {
    const payload = JSON.parse(
      Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as { session_id?: unknown };
    return typeof payload.session_id === 'string' && UUID_RE.test(payload.session_id)
      ? payload.session_id
      : null;
  } catch {
    return null;
  }
}

function guessDeviceType(userAgent: string | undefined): DeviceType {
  const ua = (userAgent ?? '').toLowerCase();
  if (/ipad|tablet/.test(ua)) return DeviceType.TABLET;
  // React Native's HTTP clients (okhttp on Android, CFNetwork/Darwin on iOS)
  // and mobile browsers.
  if (/okhttp|cfnetwork|darwin|expo|android|iphone|mobile/.test(ua)) return DeviceType.MOBILE;
  if (/windows|macintosh|linux|x11/.test(ua)) return DeviceType.DESKTOP;
  return DeviceType.WEB;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly supabaseService: SupabaseService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async authenticate(
    accessToken: string,
    client: RequestClientInfo = {},
  ): Promise<CurrentUser> {
    if (accessToken.startsWith('demo.')) {
      return this.authenticateDemoSession(accessToken.slice('demo.'.length));
    }

    const supabaseUser =
      await this.supabaseService.verifyAccessToken(accessToken);

    let applicationUser = await this.prisma.user.findUnique({
      where: {
        id: supabaseUser.id,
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

    if (!applicationUser) {
      applicationUser = await this.syncUser(supabaseUser);
    }

    if (applicationUser.status === UserStatus.BLOCKED) {
      throw new UnauthorizedException('Your account has been blocked.');
    }

    // Only active, non-deleted accounts may use the API (same rule as demo
    // sessions). Inactive, unverified or deleted users are turned away.
    if (
      applicationUser.status !== UserStatus.ACTIVE ||
      applicationUser.deletedAt
    ) {
      throw new UnauthorizedException('Your account is not active.');
    }

    const sessionId = readSupabaseSessionId(accessToken);
    if (sessionId) {
      await this.trackSession(applicationUser.id, sessionId, client);
    }

    return this.toCurrentUser(applicationUser, sessionId);
  }

  /**
   * Records each Supabase login session in `user_sessions` (row id = the
   * token's `session_id`) and rejects sessions the user has revoked, so
   * "sign out this device" takes effect on the very next request.
   */
  private async trackSession(
    userId: string,
    sessionId: string,
    client: RequestClientInfo,
  ): Promise<void> {
    const session = await this.prisma.userSession.findUnique({
      where: { id: sessionId },
    });

    if (session) {
      if (session.userId !== userId || session.revokedAt) {
        throw new UnauthorizedException(
          'This session has been signed out. Please sign in again.',
        );
      }
      // Refresh "last active" at most every 5 minutes to avoid a write per request.
      if (Date.now() - session.lastActivityAt.getTime() > SESSION_TOUCH_MS) {
        await this.prisma.userSession.update({
          where: { id: sessionId },
          data: { lastActivityAt: new Date() },
        });
      }
      return;
    }

    try {
      await this.prisma.userSession.create({
        data: {
          id: sessionId,
          userId,
          deviceType: guessDeviceType(client.userAgent),
          userAgent: client.userAgent?.slice(0, 1000) ?? null,
          ipAddress: client.ipAddress?.slice(0, 45) ?? null,
          createdBy: userId,
        },
      });
    } catch (error) {
      // Two first requests of the same session can race; the row exists now.
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }
    }
  }

  async listDemoUsers() {
    this.assertDemoMode();
    return this.prisma.user.findMany({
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
  }

  async createDemoSession(email: string) {
    this.assertDemoMode();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail.endsWith('@aaspass.test')) {
      throw new UnauthorizedException(
        'Choose an active demo account from the list.',
      );
    }
    const user = await this.prisma.user.findFirst({
      where: {
        email: normalizedEmail,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
      select: { id: true, email: true },
    });
    if (!user) {
      throw new UnauthorizedException(
        'Choose an active demo account from the list.',
      );
    }

    const token = await this.jwtService.signAsync(
      { sub: user.id, demo: true },
      {
        secret: this.demoSigningSecret(),
        issuer: 'aaspass-demo',
        audience: 'aaspass-api',
        expiresIn: '12h',
      },
    );
    return {
      access_token: `demo.${token}`,
      token_type: 'bearer',
      expires_in: 43200,
      user,
    };
  }

  private async authenticateDemoSession(token: string): Promise<CurrentUser> {
    this.assertDemoMode();

    let payload: { sub?: string; demo?: boolean };
    try {
      payload = await this.jwtService.verifyAsync(token, {
        secret: this.demoSigningSecret(),
        issuer: 'aaspass-demo',
        audience: 'aaspass-api',
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired demo session.');
    }
    if (!payload.demo || !payload.sub) {
      throw new UnauthorizedException('Invalid demo session.');
    }

    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, status: UserStatus.ACTIVE, deletedAt: null },
      include: {
        role: {
          include: {
            rolePermissions: { include: { permission: true } },
          },
        },
      },
    });
    if (!user) {
      throw new UnauthorizedException('Demo account is no longer active.');
    }
    return this.toCurrentUser(user);
  }

  private toCurrentUser(user: {
    id: string;
    email: string | null;
    phone: string | null;
    roleId: string;
    role: {
      code: string;
      rolePermissions: { permission: { code: string } }[];
    };
    status: UserStatus;
  }, sessionId: string | null = null): CurrentUser {
    return new CurrentUser(
      user.id,
      user.email,
      user.phone,
      user.roleId,
      user.role.code,
      user.role.rolePermissions.map(({ permission }) => permission.code),
      user.status,
      sessionId,
    );
  }

  private assertDemoMode(): void {
    if (process.env.NODE_ENV === 'production') {
      throw new NotFoundException();
    }
  }

  private demoSigningSecret(): string {
    const serviceRoleKey = this.configService.getOrThrow<string>(
      'supabase.serviceRoleKey',
    );
    return createHmac('sha256', serviceRoleKey)
      .update('aaspass-development-demo-session-v1')
      .digest('hex');
  }

  private async syncUser(supabaseUser: User) {
    const customerRole = await this.prisma.role.findFirst({
      where: {
        code: 'CUSTOMER',
      },
      include: {
        rolePermissions: {
          include: {
            permission: true,
          },
        },
      },
    });

    if (!customerRole) {
      throw new NotFoundException('Default customer role not found.');
    }

    return this.prisma.user.create({
      data: {
        id: supabaseUser.id,
        email: supabaseUser.email || null,
        phone: supabaseUser.phone || null,
        firstName:
          (supabaseUser.user_metadata?.first_name as string) ||
          (supabaseUser.user_metadata?.firstName as string) ||
          '',
        lastName:
          (supabaseUser.user_metadata?.last_name as string) ||
          (supabaseUser.user_metadata?.lastName as string) ||
          '',
        status: UserStatus.ACTIVE,
        roleId: customerRole.id,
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
  }
}
