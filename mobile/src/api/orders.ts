// ---------------------------------------------------------------------------
// Orders API — mirrors the backend OrdersModule exactly.
// ---------------------------------------------------------------------------

import { apiFetch } from "./client";

export type OrderStatusResponse =
  | "PENDING" | "CONFIRMED" | "PREPARING" | "READY_FOR_PICKUP"
  | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | "FAILED";

export type OrderItemResponse = {
  id: string;
  storeProductId: string;
  quantity: number;
  productNameSnapshot: string;
  unitSnapshot: string;
  mrpSnapshot: number;
  sellingPriceSnapshot: number;
  subtotal: number;
  fulfillmentStatus: string;
  replacements: {
    id: string;
    originalStoreProductId: string;
    replacementStoreProductId: string;
    status: "PENDING" | "ACCEPTED" | "REJECTED" | "CANCELLED";
    replacementProductNameSnapshot: string;
    replacementUnitSnapshot: string;
    replacementMrpSnapshot: number;
    replacementSellingPriceSnapshot: number;
    replacementGstRateSnapshot: number;
    replacementSubtotal: number;
    merchantReason: string | null;
    customerResponse: string | null;
    requestedAt: string;
    respondedAt: string | null;
  }[];
};

export type OrderResponse = {
  id: string;
  storeId: string;
  orderNumber: string;
  status: OrderStatusResponse;
  paymentStatus: "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "PARTIALLY_REFUNDED";
  paymentMethod: "COD" | "UPI" | "CARD" | "NET_BANKING" | "WALLET" | null;
  fulfillmentType: "DELIVERY" | "PICKUP";
  subtotal: number;
  discountAmount: number;
  /** Coupon applied at checkout, if any. */
  couponCode?: string | null;
  taxAmount: number;
  deliveryFee: number;
  totalAmount: number;
  /** Address snapshot saved on the order when it was placed. */
  deliveryReceiverName: string;
  deliveryPhone: string;
  deliveryHouseNo: string;
  deliveryStreet: string | null;
  deliveryArea: string;
  deliveryLandmark: string | null;
  deliveryCity: string;
  deliveryState: string;
  deliveryPincode: string;
  deliveryInstructions: string | null;
  placedAt: string;
  deliveredAt?: string | null;
  cancelledAt: string | null;
  items: OrderItemResponse[];
};

export const listOrders = () => apiFetch<OrderResponse[]>("/orders");
export const getOrder = (orderId: string) => apiFetch<OrderResponse>(`/orders/${orderId}`);

export const cancelOrder = (orderId: string, reason?: string) =>
  apiFetch<OrderResponse>(`/orders/${orderId}/cancel`, {
    method: "POST",
    body: JSON.stringify(reason ? { reason } : {}),
  });

export const createOrder = (body: {
  addressId: string;
  fulfillmentType: "DELIVERY" | "PICKUP";
  notes?: string;
  couponCode?: string;
}) =>
  apiFetch<OrderResponse>("/orders", { method: "POST", body: JSON.stringify(body) });

export const respondToOrderItemReplacement = (
  orderId: string,
  replacementId: string,
  accept: boolean,
) =>
  apiFetch<OrderResponse>(`/orders/${orderId}/replacements/${replacementId}/respond`, {
    method: "POST",
    body: JSON.stringify({ accept }),
  });
