import { CouponDiscountType, Prisma } from '@prisma/client';

/** The coupon fields that decide whether and how much it applies. */
export type CouponRules = {
  discountType: CouponDiscountType;
  percentOff: Prisma.Decimal | null;
  maxDiscountAmount: Prisma.Decimal | null;
  minOrderAmount: Prisma.Decimal;
  storeId: string | null;
  startsAt: Date;
  endsAt: Date | null;
  usageLimit: number | null;
  perUserLimit: number;
  usedCount: number;
  isActive: boolean;
  deletedAt: Date | null;
};

/** The order the coupon is being applied to. */
export type CouponContext = {
  storeId: string;
  /** Item total at current prices, before tax and delivery. */
  subtotal: Prisma.Decimal;
  deliveryFee: Prisma.Decimal;
  isDelivery: boolean;
  /** How many times this customer already used this coupon (not released). */
  userRedemptions: number;
  now: Date;
};

export type CouponEvaluation =
  | { ok: true; discount: Prisma.Decimal }
  | { ok: false; reason: string };

const rupees = (amount: Prisma.Decimal) =>
  `₹${amount.toDecimalPlaces(2).toFixed(amount.isInteger() ? 0 : 2)}`;

/**
 * Decides whether a coupon can be used on an order and how much it takes off.
 * Pure function: the same rules run for the checkout preview and for the
 * real order, so the customer is never shown a discount they won't get.
 *
 * - PERCENTAGE: percentOff of the item total, capped at maxDiscountAmount.
 * - FREE_DELIVERY: the delivery fee (delivery orders that have a fee only).
 */
export function evaluateCoupon(
  coupon: CouponRules,
  context: CouponContext,
): CouponEvaluation {
  if (!coupon.isActive || coupon.deletedAt) {
    return { ok: false, reason: 'This coupon is no longer active.' };
  }
  if (coupon.storeId && coupon.storeId !== context.storeId) {
    return { ok: false, reason: 'This coupon is not valid at this store.' };
  }
  if (context.now < coupon.startsAt) {
    return { ok: false, reason: 'This coupon is not active yet.' };
  }
  if (coupon.endsAt && context.now > coupon.endsAt) {
    return { ok: false, reason: 'This coupon has expired.' };
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return { ok: false, reason: 'This coupon has been fully redeemed.' };
  }
  if (context.userRedemptions >= coupon.perUserLimit) {
    return {
      ok: false,
      reason:
        coupon.perUserLimit === 1
          ? 'You have already used this coupon.'
          : `You can use this coupon only ${coupon.perUserLimit} times.`,
    };
  }
  if (context.subtotal.lessThan(coupon.minOrderAmount)) {
    const shortBy = coupon.minOrderAmount.sub(context.subtotal);
    return {
      ok: false,
      reason: `Add items worth ${rupees(shortBy)} more to use this coupon (minimum order ${rupees(coupon.minOrderAmount)}).`,
    };
  }

  if (coupon.discountType === CouponDiscountType.FREE_DELIVERY) {
    if (!context.isDelivery) {
      return { ok: false, reason: 'Free delivery coupons apply to delivery orders only.' };
    }
    if (context.deliveryFee.lessThanOrEqualTo(0)) {
      return { ok: false, reason: 'Delivery is already free for this order.' };
    }
    return { ok: true, discount: context.deliveryFee.toDecimalPlaces(2) };
  }

  // PERCENTAGE
  const percent = coupon.percentOff ?? new Prisma.Decimal(0);
  let discount = context.subtotal
    .mul(percent)
    .div(100)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
  if (coupon.maxDiscountAmount && discount.greaterThan(coupon.maxDiscountAmount)) {
    discount = coupon.maxDiscountAmount;
  }
  if (discount.greaterThan(context.subtotal)) discount = context.subtotal;
  if (discount.lessThanOrEqualTo(0)) {
    return { ok: false, reason: 'This coupon gives no discount on this order.' };
  }
  return { ok: true, discount };
}

/** Coupon codes are case-insensitive: stored and compared in uppercase. */
export const normalizeCouponCode = (code: string) => code.trim().toUpperCase();
