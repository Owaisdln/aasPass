import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CartStatus,
  Coupon,
  CouponDiscountType,
  CouponRedemptionStatus,
  FulfillmentType,
  Prisma,
} from '@prisma/client';

import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { calculateDeliveryFee } from '../../orders/utils/delivery-fee';
import {
  CouponPreviewDto,
  CouponResponseDto,
  CreateCouponDto,
  UpdateCouponDto,
  ValidateCouponDto,
} from '../dto/coupon.dto';
import { evaluateCoupon, normalizeCouponCode } from '../utils/evaluate-coupon';

const toNumber = (value: Prisma.Decimal | null) => (value === null ? null : Number(value));

function toResponse(coupon: Coupon): CouponResponseDto {
  return {
    id: coupon.id,
    code: coupon.code,
    title: coupon.title,
    description: coupon.description,
    discountType: coupon.discountType,
    percentOff: toNumber(coupon.percentOff),
    maxDiscountAmount: toNumber(coupon.maxDiscountAmount),
    minOrderAmount: Number(coupon.minOrderAmount),
    storeId: coupon.storeId,
    startsAt: coupon.startsAt,
    endsAt: coupon.endsAt,
    usageLimit: coupon.usageLimit,
    perUserLimit: coupon.perUserLimit,
    usedCount: coupon.usedCount,
    isActive: coupon.isActive,
    createdAt: coupon.createdAt,
  };
}

/** What order creation needs to apply a coupon. */
export type CouponOrderContext = {
  code: string;
  userId: string;
  storeId: string;
  subtotal: Prisma.Decimal;
  deliveryFee: Prisma.Decimal;
  isDelivery: boolean;
};

@Injectable()
export class CouponsService {
  constructor(private readonly prisma: PrismaService) {}

  // ── Store owner: manage own store's coupons ──────────────────────────────

  async listMyStoreCoupons(userId: string): Promise<CouponResponseDto[]> {
    const store = await this.resolveOwnStore(userId);
    const coupons = await this.prisma.coupon.findMany({
      where: { storeId: store.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return coupons.map(toResponse);
  }

  async createMyStoreCoupon(userId: string, dto: CreateCouponDto): Promise<CouponResponseDto> {
    const store = await this.resolveOwnStore(userId);
    const isPercentage = dto.discountType === CouponDiscountType.PERCENTAGE;

    try {
      const coupon = await this.prisma.coupon.create({
        data: {
          code: normalizeCouponCode(dto.code),
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          discountType: dto.discountType,
          percentOff: isPercentage ? new Prisma.Decimal(dto.percentOff ?? 0) : null,
          maxDiscountAmount:
            isPercentage && dto.maxDiscountAmount !== undefined
              ? new Prisma.Decimal(dto.maxDiscountAmount)
              : null,
          minOrderAmount: new Prisma.Decimal(dto.minOrderAmount ?? 0),
          storeId: store.id,
          endsAt: dto.endsAt ?? null,
          usageLimit: dto.usageLimit ?? null,
          perUserLimit: dto.perUserLimit ?? 1,
          createdBy: userId,
          updatedBy: userId,
        },
      });
      return toResponse(coupon);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This coupon code is already in use. Pick another code.');
      }
      throw error;
    }
  }

  async updateMyStoreCoupon(
    userId: string,
    couponId: string,
    dto: UpdateCouponDto,
  ): Promise<CouponResponseDto> {
    const store = await this.resolveOwnStore(userId);
    const coupon = await this.prisma.coupon.findFirst({
      where: { id: couponId, storeId: store.id, deletedAt: null },
    });
    if (!coupon) throw new NotFoundException('Coupon not found');

    const isPercentage = coupon.discountType === CouponDiscountType.PERCENTAGE;
    if (!isPercentage && (dto.percentOff !== undefined || dto.maxDiscountAmount !== undefined)) {
      throw new BadRequestException('Free delivery coupons have no percentage or cap.');
    }

    const updated = await this.prisma.coupon.update({
      where: { id: coupon.id },
      data: {
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.title !== undefined && { title: dto.title.trim() }),
        ...(dto.description !== undefined && { description: dto.description.trim() || null }),
        ...(dto.percentOff !== undefined && { percentOff: new Prisma.Decimal(dto.percentOff) }),
        ...(dto.maxDiscountAmount !== undefined && {
          maxDiscountAmount:
            dto.maxDiscountAmount === null ? null : new Prisma.Decimal(dto.maxDiscountAmount),
        }),
        ...(dto.minOrderAmount !== undefined && {
          minOrderAmount: new Prisma.Decimal(dto.minOrderAmount),
        }),
        ...(dto.endsAt !== undefined && { endsAt: dto.endsAt }),
        ...(dto.usageLimit !== undefined && { usageLimit: dto.usageLimit }),
        ...(dto.perUserLimit !== undefined && { perUserLimit: dto.perUserLimit }),
        updatedBy: userId,
      },
    });
    return toResponse(updated);
  }

  // ── Customer: browse and preview ─────────────────────────────────────────

  /**
   * Offers a customer can still use at a store: that store's coupons plus
   * platform-wide ones that are live, not exhausted and not used up by them.
   * Minimum order isn't checked here (the cart can still change).
   */
  async listAvailable(userId: string, storeId: string): Promise<CouponResponseDto[]> {
    const now = new Date();
    const coupons = await this.prisma.coupon.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        startsAt: { lte: now },
        OR: [{ storeId }, { storeId: null }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
      },
      orderBy: [{ storeId: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    });

    const usage = await this.userRedemptionCounts(userId, coupons.map((c) => c.id));
    return coupons
      .filter((c) => c.usageLimit === null || c.usedCount < c.usageLimit)
      .filter((c) => (usage.get(c.id) ?? 0) < c.perUserLimit)
      .map(toResponse);
  }

  /** Preview a code against the customer's current cart for that store. */
  async validate(userId: string, dto: ValidateCouponDto): Promise<CouponPreviewDto> {
    const coupon = await this.prisma.coupon.findUnique({
      where: { code: normalizeCouponCode(dto.code) },
    });
    if (!coupon) throw new NotFoundException('Invalid coupon code.');

    const { subtotal, deliveryFee } = await this.cartTotals(userId, dto.storeId, dto.fulfillmentType);
    const userRedemptions = (await this.userRedemptionCounts(userId, [coupon.id])).get(coupon.id) ?? 0;

    const result = evaluateCoupon(coupon, {
      storeId: dto.storeId,
      subtotal,
      deliveryFee,
      isDelivery: dto.fulfillmentType === FulfillmentType.DELIVERY,
      userRedemptions,
      now: new Date(),
    });
    if (!result.ok) throw new BadRequestException(result.reason);

    return {
      code: coupon.code,
      title: coupon.title,
      discountType: coupon.discountType,
      discountAmount: Number(result.discount),
      subtotal: Number(subtotal),
      deliveryFee: Number(deliveryFee),
    };
  }

  // ── Order integration (called inside the order transaction) ──────────────

  /**
   * Checks and reserves a coupon for an order being placed. Increments the
   * coupon's usedCount first, which locks the coupon row until the order
   * transaction ends, so two customers can't both take the last use.
   */
  async reserveForOrder(
    tx: Prisma.TransactionClient,
    context: CouponOrderContext,
  ): Promise<{ coupon: Coupon; discount: Prisma.Decimal }> {
    const existing = await tx.coupon.findUnique({
      where: { code: normalizeCouponCode(context.code) },
      select: { id: true },
    });
    if (!existing) throw new BadRequestException('Invalid coupon code.');

    const coupon = await tx.coupon.update({
      where: { id: existing.id },
      data: { usedCount: { increment: 1 } },
    });

    const userRedemptions = await tx.couponRedemption.count({
      where: {
        couponId: coupon.id,
        userId: context.userId,
        status: CouponRedemptionStatus.APPLIED,
      },
    });

    // Evaluate against the count *before* this order's increment.
    const result = evaluateCoupon(
      { ...coupon, usedCount: coupon.usedCount - 1 },
      {
        storeId: context.storeId,
        subtotal: context.subtotal,
        deliveryFee: context.deliveryFee,
        isDelivery: context.isDelivery,
        userRedemptions,
        now: new Date(),
      },
    );
    if (!result.ok) throw new BadRequestException(result.reason);

    return { coupon, discount: result.discount };
  }

  async recordRedemption(
    tx: Prisma.TransactionClient,
    couponId: string,
    userId: string,
    orderId: string,
    discount: Prisma.Decimal,
  ): Promise<void> {
    await tx.couponRedemption.create({
      data: { couponId, userId, orderId, discountAmount: discount },
    });
  }

  /** Gives the coupon use back when an order is cancelled, rejected or fails. */
  async releaseForOrder(tx: Prisma.TransactionClient, orderId: string): Promise<void> {
    const redemption = await tx.couponRedemption.findUnique({ where: { orderId } });
    if (!redemption || redemption.status !== CouponRedemptionStatus.APPLIED) return;

    await tx.couponRedemption.update({
      where: { id: redemption.id },
      data: { status: CouponRedemptionStatus.RELEASED, releasedAt: new Date() },
    });
    await tx.coupon.updateMany({
      where: { id: redemption.couponId, usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
  }

  // ── helpers ──────────────────────────────────────────────────────────────

  private async userRedemptionCounts(userId: string, couponIds: string[]) {
    if (!couponIds.length) return new Map<string, number>();
    const rows = await this.prisma.couponRedemption.groupBy({
      by: ['couponId'],
      where: {
        userId,
        couponId: { in: couponIds },
        status: CouponRedemptionStatus.APPLIED,
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.couponId, row._count._all]));
  }

  /** Item total at current prices and the delivery fee, same as checkout. */
  private async cartTotals(userId: string, storeId: string, fulfillmentType: FulfillmentType) {
    const cart = await this.prisma.cart.findFirst({
      where: { userId, storeId, status: CartStatus.ACTIVE, deletedAt: null },
      include: {
        items: { include: { storeProduct: { select: { sellingPrice: true } } } },
        store: { include: { deliverySetting: true } },
      },
    });
    if (!cart || !cart.items.length) {
      throw new BadRequestException('Add items from this store to your cart first.');
    }

    const subtotal = cart.items.reduce(
      (sum, item) => sum.add(new Prisma.Decimal(item.storeProduct.sellingPrice).mul(item.quantity)),
      new Prisma.Decimal(0),
    );
    const deliveryFee = calculateDeliveryFee(fulfillmentType, subtotal, cart.store.deliverySetting);
    return { subtotal, deliveryFee };
  }

  private async resolveOwnStore(userId: string) {
    const store = await this.prisma.store.findFirst({
      where: { ownerId: userId, deletedAt: null },
      select: { id: true },
    });
    if (!store) throw new NotFoundException('Store not found');
    return store;
  }
}
