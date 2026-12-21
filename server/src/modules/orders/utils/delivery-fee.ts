import { FulfillmentType, Prisma } from '@prisma/client';

/**
 * Delivery fee for an order: free for pickup, free above the store's
 * "free delivery above" threshold, otherwise the store's delivery charge.
 * Shared by order creation and the coupon preview so both always agree.
 */
export function calculateDeliveryFee(
  fulfillmentType: FulfillmentType,
  subtotal: Prisma.Decimal,
  deliverySettings: {
    deliveryCharge: Prisma.Decimal | number;
    freeDeliveryAbove: Prisma.Decimal | number | null;
  } | null,
): Prisma.Decimal {
  if (fulfillmentType !== FulfillmentType.DELIVERY || !deliverySettings) {
    return new Prisma.Decimal(0);
  }

  if (
    deliverySettings.freeDeliveryAbove !== null &&
    subtotal.greaterThanOrEqualTo(deliverySettings.freeDeliveryAbove)
  ) {
    return new Prisma.Decimal(0);
  }

  return new Prisma.Decimal(deliverySettings.deliveryCharge);
}
