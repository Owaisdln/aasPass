import { Logger } from '@nestjs/common';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';

import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { AuthService } from '../auth/services/auth.service';
import { isCorsOriginAllowed } from '../../common/cors-origin';

export const ORDER_CREATED_EVENT = 'order.created';
export const ORDER_UPDATED_EVENT = 'order.updated';

@WebSocketGateway({
  namespace: '/orders',
  cors: {
    origin: (origin, callback) => {
      const allowed = isCorsOriginAllowed(origin);
      callback(
        allowed ? null : new Error('Origin is not allowed by CORS'),
        allowed,
      );
    },
  },
})
export class OrdersUpdatesGateway implements OnGatewayConnection {
  private readonly logger = new Logger(OrdersUpdatesGateway.name);

  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly auth: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const token: unknown = client.handshake.auth?.token as unknown;
    if (typeof token !== 'string' || !token) {
      this.logger.warn('Rejected order socket without an access token.');
      client.disconnect(true);
      return;
    }

    try {
      const user = await this.auth.authenticate(token);
      await client.join(this.customerRoom(user.id));
      const store = await this.prisma.store.findFirst({
        where: {
          ownerId: user.id,
          deletedAt: null,
        },
        select: { id: true },
      });

      if (store) await client.join(this.storeRoom(store.id));
    } catch (error) {
      this.logger.error(
        'Could not authenticate or join an order update socket.',
        error instanceof Error ? error.stack : undefined,
      );
      client.disconnect(true);
    }
  }

  notifyOrderCreated(storeId: string, orderId: string): void {
    this.server
      .to(this.storeRoom(storeId))
      .emit(ORDER_CREATED_EVENT, { storeId, orderId });
  }

  notifyOrderUpdated(userId: string, storeId: string, orderId: string): void {
    this.server
      .to(this.storeRoom(storeId))
      .emit(ORDER_UPDATED_EVENT, { storeId, orderId });
    this.server
      .to(this.customerRoom(userId))
      .emit(ORDER_UPDATED_EVENT, { storeId, orderId });
  }

  private storeRoom(storeId: string): string {
    return `store:${storeId}`;
  }

  private customerRoom(userId: string): string {
    return `customer:${userId}`;
  }

}
