import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';

import { CurrentUser } from '../../../common/identity/current-user.model';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AppRole } from '../constants/roles.constants';

/**
 * Allows the request when the authenticated user is an ADMIN or owns an
 * active store.
 *
 * Store ownership is checked in the database instead of by role code,
 * because POST /stores lets any user open a store without changing their
 * role (some store owners still have the CUSTOMER role).
 *
 * Must run after SupabaseAuthGuard, which sets request.user.
 */
@Injectable()
export class StoreOwnerOrAdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const currentUser = request.user as CurrentUser | undefined;

    if (!currentUser) {
      throw new ForbiddenException('Authentication required.');
    }

    if (currentUser.hasRole(AppRole.ADMIN)) {
      return true;
    }

    const store = await this.prisma.store.findFirst({
      where: { ownerId: currentUser.id, deletedAt: null },
      select: { id: true },
    });

    if (!store) {
      throw new ForbiddenException(
        'Only store owners or admins can perform this action.',
      );
    }

    return true;
  }
}
