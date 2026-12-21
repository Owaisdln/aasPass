import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { ConfigModule } from '@nestjs/config';

import configuration from './config';

import { validate } from './config/env.validation';

import { PrismaModule } from './infrastructure/prisma/prisma.module';

import { SupabaseModule } from './infrastructure/supabase/supabase.module';

import { AppController } from './app.controller';

import { AuthModule } from './modules/auth/auth.module';

import { CatalogModule } from './modules/catalog/catalog.module';

import { StoresModule } from './modules/stores/stores.module';

import { UsersModule } from './modules/users/users.module';

import { InventoryModule } from './modules/inventory/inventory.module';

import { WishlistModule } from './modules/wishlist/wishlist.module';

import { OrdersModule } from './modules/orders/orders.module';

import { PaymentsModule } from './modules/payments/payments.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { CouponsModule } from './modules/coupons/coupons.module';
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      expandVariables: true,
      envFilePath: '.env',
      load: configuration,
      validate,
    }),

    PrismaModule,

    SupabaseModule,

    AuthModule,

    UsersModule,

    StoresModule,

    CatalogModule,

    InventoryModule,

    WishlistModule,

    OrdersModule,

    PaymentsModule,

    RealtimeModule,

    CouponsModule,

    // Rate limiting per client IP. Generous default so normal app use
    // (polling, live screens) never hits it; stricter limits are set on
    // sensitive routes with @Throttle (demo login, refunds).
    ThrottlerModule.forRoot([
      { name: 'default', ttl: 60_000, limit: 300 },
    ]),
  ],

  controllers: [AppController],

  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
