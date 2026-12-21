import { Module } from '@nestjs/common';

import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

import { CouponsController } from './controllers/coupons.controller';
import { CouponsService } from './services/coupons.service';

/** Coupons & offers: store coupons (vendor app) and platform-wide coupons. */
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [CouponsController],
  providers: [CouponsService],
  exports: [CouponsService],
})
export class CouponsModule {}
