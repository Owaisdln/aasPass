// ---------------------------------------------------------------------------
// Coupons API — backend CouponsController (/coupons)
// ---------------------------------------------------------------------------

import { apiFetch } from "./client";

export type CouponResponse = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  discountType: "PERCENTAGE" | "FREE_DELIVERY";
  percentOff: number | null;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  /** null = valid at every store (aasPass offer). */
  storeId: string | null;
  endsAt: string | null;
};

export type CouponPreview = {
  code: string;
  title: string;
  discountType: "PERCENTAGE" | "FREE_DELIVERY";
  /** Amount taken off the order total. */
  discountAmount: number;
};

/** Offers the signed-in customer can use at a store. */
export const listAvailableCoupons = (storeId: string) =>
  apiFetch<CouponResponse[]>(`/coupons/available?storeId=${encodeURIComponent(storeId)}`);

/** Checks a code against the customer's cart; throws with the reason if it can't be used. */
export const previewCoupon = (
  code: string,
  storeId: string,
  fulfillmentType: "DELIVERY" | "PICKUP",
) =>
  apiFetch<CouponPreview>("/coupons/validate", {
    method: "POST",
    body: JSON.stringify({ code, storeId, fulfillmentType }),
  });

/** Short human description, e.g. "20% off up to ₹100 · min ₹199". */
export const describeCoupon = (coupon: CouponResponse) => {
  const main =
    coupon.discountType === "FREE_DELIVERY"
      ? "Free delivery"
      : `${coupon.percentOff ?? 0}% off${coupon.maxDiscountAmount ? ` up to ₹${coupon.maxDiscountAmount}` : ""}`;
  return coupon.minOrderAmount > 0 ? `${main} · min order ₹${coupon.minOrderAmount}` : main;
};
