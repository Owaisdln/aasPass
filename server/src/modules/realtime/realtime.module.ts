import { Module } from '@nestjs/common';

import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { CatalogUpdatesGateway } from './catalog-updates.gateway';
import { OrdersUpdatesGateway } from './orders-updates.gateway';

@Module({
  imports: [PrismaModule, AuthModule],
  providers: [CatalogUpdatesGateway, OrdersUpdatesGateway],
  exports: [CatalogUpdatesGateway, OrdersUpdatesGateway],
})
export class RealtimeModule {}
