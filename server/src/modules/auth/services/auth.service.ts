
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
export type RequestClientInfo = {
  userAgent?: string;
  ipAddress?: string;
};

const SESSION_TOUCH_MS = 5 * 60 * 1000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CUSTOMER_ROLE = 'CUSTOMER';

const applicationUserInclude = {
  role: {
    include: {
      rolePermissions: {
        include: {
          permission: true,
        },
      },
    },
  },
} satisfies Prisma.UserInclude;

type ApplicationUser = Prisma.UserGetPayload<{
  include: typeof applicationUserInclude;
}>;

/**
 * Reads the session_id claim from a Supabase access token.
 * This is only called after Supabase has verified the token signature.
 */
export function readSupabaseSessionId(accessToken: string): string | null {
  try {
    const payload = JSON.parse(
      Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString(
        'utf8',
      ),
    ) as { session_id?: unknown };

    return typeof payload.session_id === 'string' &&
      UUID_RE.test(payload.session_id)
      ? payload.session_id
      : null;
  } catch {
    return null;
  }
}

function guessDeviceType(userAgent: string | undefined): DeviceType {
  const ua = (userAgent ?? '').toLowerCase();

  if (/ipad|tablet/.test(ua)) return DeviceType.TABLET;

  if (/okhttp|cfnetwork|darwin|expo|android|iphone|mobile/.test(ua)) {
    return DeviceType.MOBILE;
  }

  if (/windows|macintosh|linux|x11/.test(ua)) {
    return DeviceType.DESKTOP;
  }

  return DeviceType.WEB;
}

type VerifiedCustomerPhone = {
  phone: string;
  verifiedAt: Date;
};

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

    // Supabase validates the access token and returns the authoritative user.
    const supabaseUser =
      await this.supabaseService.verifyAccessToken(accessToken);

    let applicationUser: ApplicationUser | null =
      await this.prisma.user.findUnique({
        where: {
          id: supabaseUser.id,
        },
        include: applicationUserInclude,
      });

    if (!applicationUser) {
      applicationUser = await this.syncUser(supabaseUser);
    }

    // Phone OTP is mandatory for customers, including existing accounts.
    // Vendor/admin policies are intentionally not changed by this rule.
    if (applicationUser.role.code === CUSTOMER_ROLE) {
      const verifiedPhone = this.getVerifiedCustomerPhone(supabaseUser);

      applicationUser = await this.syncCustomerPhoneVerification(
        applicationUser,
        verifiedPhone,
      );
    }

    if (!applicationUser.role.isActive) {
      throw new UnauthorizedException(
        'Your account role is currently unavailable.',
      );
    }

    if (applicationUser.status === UserStatus.BLOCKED) {
      throw new UnauthorizedException('Your account has been blocked.');
    }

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
   * Returns the verified phone number and its Supabase confirmation time.
   * Never trusts a phone number supplied by the client application.
   */
  private getVerifiedCustomerPhone(
    supabaseUser: User,
  ): VerifiedCustomerPhone {
    const phone = supabaseUser.phone?.trim();
    const confirmedAt = supabaseUser.phone_confirmed_at;

    if (!phone || !confirmedAt) {
      throw new UnauthorizedException(
        'Phone number verification is required. Please verify your phone number and sign in again.',
      );
    }

    const verifiedAt = new Date(confirmedAt);

    if (Number.isNaN(verifiedAt.getTime())) {
      throw new UnauthorizedException(
        'Phone verification could not be validated. Please verify your phone number again.',
      );
    }

    return { phone, verifiedAt };
  }

  /**
   * Synchronizes Supabase's verified customer phone into the aasPass user
   * record. A unique-phone conflict must never silently link two accounts.
   */
  private async syncCustomerPhoneVerification(
    applicationUser: ApplicationUser,
    verifiedPhone: VerifiedCustomerPhone,
  ): Promise<ApplicationUser> {
    const alreadySynchronized =
      applicationUser.phone === verifiedPhone.phone &&
      applicationUser.phoneVerifiedAt?.getTime() ===
        verifiedPhone.verifiedAt.getTime();

    if (alreadySynchronized) {
      return applicationUser;
    }

    try {
      return await this.prisma.user.update({
        where: { id: applicationUser.id },
        data: {
          phone: verifiedPhone.phone,
          phoneVerifiedAt: verifiedPhone.verifiedAt,
        },
        include: applicationUserInclude,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new UnauthorizedException(
          'This phone number is already associated with another account. Please contact support.',
        );
      }

      throw error;
    }
  }

  /**
   * Records each Supabase login session in user_sessions.
   *
   * The session ID comes from the verified Supabase token.
   * Existing sessions are checked for ownership and revocation.
   * Concurrent creation conflicts are re-read and validated.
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
      this.assertSessionUsable(session, userId);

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
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }

      const racedSession = await this.prisma.userSession.findUnique({
        where: { id: sessionId },
      });

      if (!racedSession) {
        throw new UnauthorizedException(
          'Unable to validate this session. Please sign in again.',
        );
      }

      this.assertSessionUsable(racedSession, userId);
    }
  }

  private assertSessionUsable(
    session: { userId: string; revokedAt: Date | null },
    userId: string,
  ): void {
    if (session.userId !== userId || session.revokedAt) {
      throw new UnauthorizedException(
        'This session has been signed out. Please sign in again.',
      );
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

  private async authenticateDemoSession(
    token: string,
  ): Promise<CurrentUser> {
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
      where: {
        id: payload.sub,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
      include: applicationUserInclude,
    });

    if (!user || !user.role.isActive) {
      throw new UnauthorizedException('Demo account is no longer active.');
    }

    return this.toCurrentUser(user);
  }

  private toCurrentUser(
    user: ApplicationUser,
    sessionId: string | null = null,
  ): CurrentUser {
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

  /**
   * Creates a first-time customer only after Supabase phone verification.
   * If concurrent requests create the same user, re-read that exact user.
   * A phone/email conflict with a different account is not treated as success.
   */
  private async syncUser(supabaseUser: User): Promise<ApplicationUser> {
    const verifiedPhone = this.getVerifiedCustomerPhone(supabaseUser);

    const customerRole = await this.prisma.role.findFirst({
      where: {
        code: CUSTOMER_ROLE,
        isActive: true,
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
      throw new NotFoundException(
        'An active default customer role was not found.',
      );
    }

    try {
      return await this.prisma.user.create({
        data: {
          id: supabaseUser.id,
          email: supabaseUser.email || null,
          phone: verifiedPhone.phone,
          phoneVerifiedAt: verifiedPhone.verifiedAt,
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
        include: applicationUserInclude,
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }

      // A concurrent first login may have inserted this same Supabase user.
      const racedUser = await this.prisma.user.findUnique({
        where: { id: supabaseUser.id },
        include: applicationUserInclude,
      });

      // If this ID does not exist, the conflict may be another account's
      // unique phone/email. Preserve the original database error.
      if (!racedUser) {
        throw error;
      }

      if (
        racedUser.role.code !== CUSTOMER_ROLE ||
        !racedUser.role.isActive ||
        racedUser.phone !== verifiedPhone.phone
      ) {
        throw new UnauthorizedException(
          'Unable to safely complete customer account provisioning.',
        );
      }

      return racedUser;
    }
  }
}
