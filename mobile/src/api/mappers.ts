// ---------------------------------------------------------------------------
// Translate backend response DTOs into the app's local domain types.
// ---------------------------------------------------------------------------

import type { DemoOrder, Session } from "../model";
import type { OrderResponse } from "./orders";
import type { UserSessionResponse } from "./users";

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Placed",
  CONFIRMED: "Confirmed",
  PREPARING: "Being packed",
  READY_FOR_PICKUP: "Ready for pickup",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  FAILED: "Failed",
};

const relative = (iso: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} days ago`;
};

export const mapOrder = (order: OrderResponse, fallbackStoreId: string): DemoOrder => ({
  id: order.orderNumber || order.id,
  serverId: order.id,
  orderNumber: order.orderNumber,
  storeId: order.storeId || fallbackStoreId,
  items: order.items
    .filter((item) => item.fulfillmentStatus !== "CANCELLED")
    .map((item) => {
      const accepted = item.replacements.find(
        (replacement) => replacement.status === "ACCEPTED",
      );
      return {
        productId: accepted?.replacementStoreProductId ?? item.storeProductId,
        quantity: item.quantity,
      };
    }),
  lines: order.items
    .filter((item) => item.fulfillmentStatus !== "CANCELLED")
    .map((item) => {
      const accepted = item.replacements.find(
        (replacement) => replacement.status === "ACCEPTED",
      );
      return {
        name: accepted?.replacementProductNameSnapshot ?? item.productNameSnapshot,
        unit: accepted?.replacementUnitSnapshot ?? item.unitSnapshot,
        quantity: item.quantity,
        price: accepted
          ? Number(accepted.replacementSellingPriceSnapshot)
          : Number(item.sellingPriceSnapshot),
      };
    }),
  total: Number(order.totalAmount),
  subtotal: Number(order.subtotal),
  discountAmount: Number(order.discountAmount),
  couponCode: order.couponCode ?? undefined,
  taxAmount: Number(order.taxAmount),
  deliveryFee: Number(order.deliveryFee),
  status: order.status,
  statusLabel: STATUS_LABELS[order.status] ?? order.status,
  placedAt: order.placedAt,
  fulfilment: order.fulfillmentType === "PICKUP" ? "pickup" : "delivery",
  deliveryInstructions: order.deliveryInstructions ?? undefined,
  deliveredAt: order.deliveredAt ?? undefined,
  // The address as it was when the order was placed (not the currently selected one).
  deliveryAddress: order.deliveryReceiverName
    ? {
        receiverName: order.deliveryReceiverName,
        phone: order.deliveryPhone,
        text: [
          order.deliveryHouseNo,
          order.deliveryStreet,
          order.deliveryArea,
          order.deliveryLandmark ? `Near ${order.deliveryLandmark}` : null,
          `${order.deliveryCity}, ${order.deliveryState} ${order.deliveryPincode}`,
        ]
          .filter((part): part is string => Boolean(part && part.trim()))
          .join(", "),
      }
    : undefined,
  payment: {
    method: order.paymentMethod && order.paymentMethod !== "COD" ? "ONLINE" : "COD",
    status: order.paymentStatus === "PAID" ? "PAID" : "PENDING",
  },
  replacements: order.items.flatMap((item) =>
    item.replacements.map((replacement) => ({
      id: replacement.id,
      originalProductId: replacement.originalStoreProductId,
      replacementProductId: replacement.replacementStoreProductId,
      quantity: item.quantity,
      replacementPriceSnapshot: Number(replacement.replacementSellingPriceSnapshot),
      replacementNameSnapshot: replacement.replacementProductNameSnapshot,
      replacementUnitSnapshot: replacement.replacementUnitSnapshot,
      merchantReason: replacement.merchantReason ?? "",
      status: replacement.status,
      requestedAt: replacement.requestedAt,
      ...(replacement.respondedAt ? { respondedAt: replacement.respondedAt } : {}),
      ...(replacement.customerResponse
        ? { customerResponse: replacement.customerResponse }
        : {}),
    })),
  ),
});

export const mapSession = (session: UserSessionResponse, index: number): Session => ({
  id: session.id,
  device: session.browser ? `${session.browser} · ${session.deviceType}` : session.deviceType,
  platform: session.os ?? session.deviceType,
  location: "—",
  lastActive: relative(session.lastActivityAt),
  // Trust the backend's flag; fall back to "most recent" for older servers.
  current: session.current ?? index === 0,
});
