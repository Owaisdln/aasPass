import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { showAlert } from "../../src/native/dialogs";
import { showToast } from "../../src/native/toast";
import { MapPin, Phone } from "lucide-react-native";
import * as api from "../../src/features/vendor/api/vendor";
import type { OrderStatus } from "../../src/features/vendor/model";
import {
  nextOrderStatuses,
  ORDER_ACTION_LABEL,
  ORDER_STATUS_LABEL,
  formatINR,
} from "../../src/features/vendor/rules";
import {
  ActionButton,
  Card,
  ErrorNote,
  Loading,
  palette,
  Screen,
  Section,
  Tag,
  timeAgo,
  TopBar,
  useVendorMutation,
} from "../../src/native/ui";

export default function OrderDetailScreen() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const [replacementFor, setReplacementFor] = useState<string | null>(null);
  const order = useQuery({
    queryKey: ["vendor", "order", orderId],
    queryFn: () => api.getOrder(orderId),
  });
  const products = useQuery({
    queryKey: ["vendor", "products"],
    queryFn: api.getStoreProducts,
  });
  const masterProducts = useQuery({
    queryKey: ["vendor", "master-products"],
    queryFn: api.getMasterProducts,
  });
  const inventory = useQuery({
    queryKey: ["vendor", "inventory"],
    queryFn: api.getInventory,
  });
  const move = useVendorMutation((status: OrderStatus) => api.setOrderStatus(orderId, status));
  const markPaid = useVendorMutation(() => api.markCodPaid(orderId), "Cash payment recorded");
  const suggestReplacement = useVendorMutation(
    ({
      orderItemId,
      replacementStoreProductId,
    }: {
      orderItemId: string;
      replacementStoreProductId: string;
    }) =>
      api.proposeOrderItemReplacement(
        orderId,
        orderItemId,
        replacementStoreProductId,
      ),
    "Replacement request sent to the customer",
  );

  if (order.isLoading)
    return (
      <>
        <TopBar title="Order" back backFallback="/(tabs)/orders" />
        <Loading />
      </>
    );
  if (order.error)
    return (
      <>
        <TopBar title="Order" back backFallback="/(tabs)/orders" />
        <ErrorNote message={order.error.message} />
      </>
    );
  const value = order.data;
  if (!value)
    return (
      <>
        <TopBar title="Order" back backFallback="/(tabs)/orders" />
        <Section>
          <Text style={{ color: palette.muted, textAlign: "center" }}>Order not found.</Text>
        </Section>
      </>
    );

  const next = nextOrderStatuses(value.status, value.fulfillmentType);
  const primary = next.find((status) => status !== "CANCELLED" && status !== "FAILED");
  const secondary = next.find((status) => status === "CANCELLED" || status === "FAILED");
  const callCustomer = () => {
    void Linking.openURL(`tel:${value.deliveryPhone}`).catch((error: unknown) => {
      showToast(error instanceof Error ? error.message : value.deliveryPhone, {
        tone: "error",
        title: "Unable to call",
      });
    });
  };

  return (
    <Screen>
      <TopBar
        title={`#${value.orderNumber}`}
        subtitle={`Placed ${timeAgo(value.placedAt)}`}
        back
        backFallback="/(tabs)/orders"
        right={
          <Tag
            text={ORDER_STATUS_LABEL[value.status]}
            tone={
              value.status === "PENDING"
                ? "yellow"
                : value.status === "DELIVERED"
                  ? "green"
                  : "neutral"
            }
          />
        }
      />
      <Section title={`Items (${value.items.length})`}>
        <Card style={{ padding: 0 }}>
          {value.items.map((item) => (
            <View
              key={item.id}
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 10,
                padding: 12,
                borderBottomWidth: 1,
                borderColor: palette.border,
              }}
            >
              <Text
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 4,
                  overflow: "hidden",
                  borderRadius: 7,
                  backgroundColor: "#E8F4EC",
                  color: palette.primaryDark,
                  fontWeight: "900",
                }}
              >
                {item.quantity}×
              </Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.ink, fontSize: 13, fontWeight: "800" }}>
                  {item.productNameSnapshot}
                </Text>
                <Text style={{ marginTop: 3, color: palette.muted, fontSize: 11 }}>
                  {item.unitSnapshot} · {formatINR(item.sellingPriceSnapshot)} each
                </Text>
                {item.fulfillmentStatus === "CANCELLED" ? (
                  <Text style={{ marginTop: 4, color: palette.danger, fontSize: 11 }}>
                    Removed from this order
                  </Text>
                ) : null}
                {(item.replacements ?? []).map((replacement) => (
                  <Text
                    key={replacement.id}
                    style={{ marginTop: 4, color: palette.warning, fontSize: 11 }}
                  >
                    {replacement.status === "PENDING"
                      ? `Waiting for customer: ${replacement.replacementProductNameSnapshot}`
                      : `${replacement.status}: ${replacement.replacementProductNameSnapshot}`}
                  </Text>
                ))}
                {api.isLiveMode() &&
                item.fulfillmentStatus === "PENDING" &&
                !(item.replacements ?? []).length &&
                ["PENDING", "CONFIRMED", "PREPARING"].includes(value.status) ? (
                  <View style={{ marginTop: 8 }}>
                    <ActionButton
                      title={
                        replacementFor === item.id
                          ? "Hide alternatives"
                          : "Suggest a replacement"
                      }
                      secondary
                      disabled={suggestReplacement.isPending}
                      onPress={() =>
                        setReplacementFor(
                          replacementFor === item.id ? null : item.id,
                        )
                      }
                    />
                    {replacementFor === item.id ? (
                      <View style={{ gap: 6, marginTop: 8 }}>
                        {(products.data ?? [])
                          .filter(
                            (product) =>
                              product.id !== item.storeProductId &&
                              product.availabilityStatus === "AVAILABLE" &&
                              (!product.trackInventory ||
                                (inventory.data ?? []).some(
                                  (stock) =>
                                    stock.storeProductId === product.id &&
                                    stock.stockQuantity >= item.quantity,
                                )),
                          )
                          .map((product) => {
                            const master = masterProducts.data?.find(
                              (candidate) =>
                                candidate.id === product.masterProductId,
                            );
                            return (
                              <Pressable
                                key={product.id}
                                disabled={suggestReplacement.isPending}
                                onPress={() =>
                                  suggestReplacement.mutate({
                                    orderItemId: item.id,
                                    replacementStoreProductId: product.id,
                                  })
                                }
                                style={{
                                  padding: 10,
                                  borderRadius: 8,
                                  backgroundColor: "#F5F8F5",
                                }}
                              >
                                <Text
                                  style={{
                                    color: palette.ink,
                                    fontSize: 12,
                                    fontWeight: "700",
                                  }}
                                >
                                  {master?.name ?? "Store product"} ·{" "}
                                  {formatINR(Number(product.sellingPrice))}
                                </Text>
                              </Pressable>
                            );
                          })}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
              <Text style={{ color: palette.ink, fontSize: 13, fontWeight: "800" }}>
                {formatINR(item.subtotal)}
              </Text>
            </View>
          ))}
        </Card>
      </Section>
      <Section title="Bill">
        <Card style={{ gap: 9 }}>
          <BillRow label="Items total" value={formatINR(value.subtotal)} />
          {value.discountAmount > 0 ? (
            <BillRow
              label={value.couponCode ? `Coupon (${value.couponCode})` : "Discount"}
              value={`− ${formatINR(value.discountAmount)}`}
            />
          ) : null}
          {value.taxAmount > 0 ? <BillRow label="Tax" value={formatINR(value.taxAmount)} /> : null}
          <BillRow
            label="Delivery fee"
            value={value.deliveryFee ? formatINR(value.deliveryFee) : "Free"}
          />
          <View style={{ height: 1, backgroundColor: palette.border }} />
          <BillRow label="Total" value={formatINR(value.totalAmount)} bold />
          <BillRow
            label={
              value.paymentMethod === "COD" ? "Cash on delivery" : `Paid by ${value.paymentMethod}`
            }
            value={value.paymentStatus === "PAID" ? "Paid" : "To collect"}
          />
          {!api.isLiveMode() &&
          value.paymentMethod === "COD" &&
          value.paymentStatus !== "PAID" &&
          ["OUT_FOR_DELIVERY", "READY_FOR_PICKUP", "DELIVERED"].includes(value.status) ? (
            <ActionButton
              title={markPaid.isPending ? "Saving…" : "Cash received"}
              secondary
              disabled={markPaid.isPending}
              onPress={() => markPaid.mutate(undefined)}
            />
          ) : null}
        </Card>
      </Section>
      <Section title={value.fulfillmentType === "PICKUP" ? "Customer pickup" : "Deliver to"}>
        <Card style={{ gap: 9 }}>
          <Text style={{ color: palette.ink, fontSize: 14, fontWeight: "800" }}>
            {value.deliveryReceiverName}
          </Text>
          <Pressable
            onPress={callCustomer}
            style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <Phone size={16} color={palette.primary} />
            <Text style={{ color: palette.primary, fontSize: 13, fontWeight: "700" }}>
              {value.deliveryPhone} · Call
            </Text>
          </Pressable>
          {value.fulfillmentType === "DELIVERY" ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <MapPin size={16} color={palette.muted} />
              <Text style={{ flex: 1, color: palette.muted, fontSize: 13, lineHeight: 19 }}>
                {[
                  value.deliveryHouseNo,
                  value.deliveryStreet,
                  value.deliveryArea,
                  value.deliveryLandmark,
                  value.deliveryCity,
                  value.deliveryPincode,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </Text>
            </View>
          ) : null}
          {value.deliveryInstructions ? (
            <Text
              style={{
                padding: 10,
                borderRadius: 8,
                color: palette.warning,
                backgroundColor: "#FFF4D6",
                fontSize: 12,
              }}
            >
              “{value.deliveryInstructions}”
            </Text>
          ) : null}
        </Card>
      </Section>
      {next.length > 0 ? (
        <Section>
          <View style={{ gap: 9 }}>
            {secondary ? (
              <ActionButton
                title={ORDER_ACTION_LABEL[secondary] ?? secondary}
                danger
                secondary
                disabled={move.isPending}
                onPress={() =>
                  showAlert(
                    `${ORDER_ACTION_LABEL[secondary]}?`,
                    "This changes the order status.",
                    [
                      { text: "Keep order", style: "cancel" },
                      {
                        text: "Confirm",
                        style: "destructive",
                        onPress: () => move.mutate(secondary),
                      },
                    ],
                  )
                }
              />
            ) : null}
            {primary ? (
              <ActionButton
                title={move.isPending ? "Updating…" : (ORDER_ACTION_LABEL[primary] ?? primary)}
                disabled={move.isPending}
                onPress={() => move.mutate(primary)}
              />
            ) : null}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}

function BillRow({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
      <Text
        style={{
          color: bold ? palette.ink : palette.muted,
          fontSize: 13,
          fontWeight: bold ? "900" : "500",
        }}
      >
        {label}
      </Text>
      <Text style={{ color: palette.ink, fontSize: 13, fontWeight: bold ? "900" : "700" }}>
        {value}
      </Text>
    </View>
  );
}
