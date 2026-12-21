import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { CurrentUser } from '../../../common/identity/current-user.model';
import { AuthenticatedUser } from '../../auth/decorators/authenticated-user.decorator';
import { SupabaseAuthGuard } from '../../auth/guards/supabase-auth.guard';
import {
  CouponPreviewDto,
  CouponResponseDto,
  CreateCouponDto,
  UpdateCouponDto,
  ValidateCouponDto,
} from '../dto/coupon.dto';
import { CouponsService } from '../services/coupons.service';

@Controller('coupons')
@UseGuards(SupabaseAuthGuard)
export class CouponsController {
  constructor(private readonly couponsService: CouponsService) {}

  // ── Store owner ──────────────────────────────────────────────────────────

  @Get('store/me')
  listMyStoreCoupons(@AuthenticatedUser() user: CurrentUser): Promise<CouponResponseDto[]> {
    return this.couponsService.listMyStoreCoupons(user.id);
  }

  @Post('store/me')
  createMyStoreCoupon(
    @AuthenticatedUser() user: CurrentUser,
    @Body() dto: CreateCouponDto,
  ): Promise<CouponResponseDto> {
    return this.couponsService.createMyStoreCoupon(user.id, dto);
  }

  @Patch('store/me/:id')
  updateMyStoreCoupon(
    @AuthenticatedUser() user: CurrentUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCouponDto,
  ): Promise<CouponResponseDto> {
    return this.couponsService.updateMyStoreCoupon(user.id, id, dto);
  }

  // ── Customer ─────────────────────────────────────────────────────────────

  /** GET /coupons/available?storeId=… — offers usable at this store. */
  @Get('available')
  listAvailable(
    @AuthenticatedUser() user: CurrentUser,
    @Query('storeId', ParseUUIDPipe) storeId: string,
  ): Promise<CouponResponseDto[]> {
    return this.couponsService.listAvailable(user.id, storeId);
  }

  /** Preview the discount a code gives on the customer's current cart. */
  @Post('validate')
  validate(
    @AuthenticatedUser() user: CurrentUser,
    @Body() dto: ValidateCouponDto,
  ): Promise<CouponPreviewDto> {
    return this.couponsService.validate(user.id, dto);
  }
}
