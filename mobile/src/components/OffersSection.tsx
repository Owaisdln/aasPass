import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { BadgePercent, CheckCircle2, Store as StoreIcon, Ticket, X } from "lucide-react-native";
import Toast from "react-native-toast-message";
import { colors, radius, spacing } from "../theme";
import { formatMoney } from "../model";
import {
  describeCoupon,
  listAvailableCoupons,
  previewCoupon,
  type CouponPreview,
  type CouponResponse,
} from "../api/coupons";
import { isBackendConfigured } from "../api/client";

type Props = {
  storeId: string;
  fulfilment: "delivery" | "pickup";
  /** Changes whenever the cart or prices change, to re-check the coupon. */
  cartKey: string;
  applied: CouponPreview | null;
  onChange: (coupon: CouponPreview | null) => void;
};

/**
 * Checkout "Offers & coupons": lists the offers available at this store,
 * lets the customer type a code, and shows the applied coupon. The discount
 * always comes from the backend so the app never promises a wrong amount.
 */
export function OffersSection({ storeId, fulfilment, cartKey, applied, onChange }: Props) {
  const [offers, setOffers] = useState<CouponResponse[]>([]);
  const [code, setCode] = useState("");
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const live = isBackendConfigured();
  const fulfillmentType = fulfilment === "pickup" ? "PICKUP" : "DELIVERY";

  useEffect(() => {
    if (!live) return;
    let active = true;
    listAvailableCoupons(storeId)
      .then((list) => active && setOffers(list))
      .catch(() => active && setOffers([]));
    return () => {
      active = false;
    };
  }, [live, storeId]);

  // Re-check the applied coupon when the cart or delivery method changes.
  useEffect(() => {
    if (!applied) return;
    let active = true;
    previewCoupon(applied.code, storeId, fulfillmentType)
      .then((fresh) => active && onChange(fresh))
      .catch((err: unknown) => {
        if (!active) return;
        onChange(null);
        Toast.show({
          type: "info",
          text1: `${applied.code} removed`,
          text2: err instanceof Error ? err.message : "It no longer applies to this order.",
        });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey, fulfillmentType]);

  const apply = async (rawCode: string) => {
    const value = rawCode.trim().toUpperCase();
    if (!value) return;
    setBusyCode(value);
    setError(null);
    try {
      const preview = await previewCoupon(value, storeId, fulfillmentType);
      onChange(preview);
      setCode("");
      Toast.show({
        type: "success",
        text1: `${preview.code} applied`,
        text2: `You save ${formatMoney(preview.discountAmount)} on this order`,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "This coupon can't be used.");
    } finally {
      setBusyCode(null);
    }
  };

  if (!live) {
    return (
      <Text style={styles.muted}>Sign in and connect to the server to use offers.</Text>
    );
  }

  return (
    <View style={styles.wrap}>
      {applied ? (
        <View style={styles.appliedCard}>
          <CheckCircle2 size={20} color={colors.primary} />
          <View style={styles.flex}>
            <Text style={styles.appliedTitle}>
              {applied.code} applied · You save {formatMoney(applied.discountAmount)}
            </Text>
            <Text style={styles.appliedSub}>{applied.title}</Text>
          </View>
          <Pressable
            onPress={() => onChange(null)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Remove coupon ${applied.code}`}
          >
            <X size={18} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ) : (
        <View style={styles.inputRow}>
          <Ticket size={18} color={colors.mutedForeground} />
          <TextInput
            value={code}
            onChangeText={(text) => {
              setCode(text.toUpperCase());
              setError(null);
            }}
            placeholder="Enter coupon code"
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="characters"
            autoCorrect={false}
            style={styles.input}
            accessibilityLabel="Coupon code"
            onSubmitEditing={() => void apply(code)}
          />
          <Pressable
            onPress={() => void apply(code)}
            disabled={!code.trim() || busyCode !== null}
            accessibilityRole="button"
            accessibilityLabel="Apply coupon code"
          >
            {busyCode === code.trim().toUpperCase() && busyCode ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Text style={[styles.applyText, !code.trim() && styles.applyDisabled]}>Apply</Text>
            )}
          </Pressable>
        </View>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {offers
        .filter((offer) => offer.code !== applied?.code)
        .map((offer) => {
          const Icon = offer.storeId ? StoreIcon : BadgePercent;
          return (
            <View key={offer.id} style={styles.offerCard}>
              <View style={styles.offerIcon}>
                <Icon size={18} color={colors.offer} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.offerTitle}>{offer.title}</Text>
                <Text style={styles.offerSub}>{describeCoupon(offer)}</Text>
                <View style={styles.codeChip}>
                  <Text style={styles.codeText}>{offer.code}</Text>
                  <Text style={styles.scopeText}>
                    {offer.storeId ? "This store" : "aasPass offer"}
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={() => void apply(offer.code)}
                disabled={busyCode !== null}
                style={({ pressed }) => [styles.offerApply, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Apply ${offer.code}`}
              >
                {busyCode === offer.code ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={styles.applyText}>Apply</Text>
                )}
              </Pressable>
            </View>
          );
        })}

      {!offers.length && !applied ? (
        <Text style={styles.muted}>No offers at this store right now.</Text>
      ) : null}
    </View>
  );
}

/**
 * Horizontal strip of offers on a store page, so customers see the deals
 * before checkout. Hidden when there are none (or when signed out).
 */
export function StoreOffersStrip({ storeId }: { storeId: string }) {
  const [offers, setOffers] = useState<CouponResponse[]>([]);
  const live = isBackendConfigured();

  useEffect(() => {
    if (!live) return;
    let active = true;
    listAvailableCoupons(storeId)
      .then((list) => active && setOffers(list))
      .catch(() => active && setOffers([]));
    return () => {
      active = false;
    };
  }, [live, storeId]);

  if (!offers.length) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.stripContent}
    >
      {offers.map((offer) => (
        <View key={offer.id} style={styles.stripCard}>
          <BadgePercent size={18} color={colors.offer} />
          <View>
            <Text style={styles.stripTitle}>{describeCoupon(offer).split(" · ")[0]}</Text>
            <Text style={styles.stripCode}>Use code {offer.code}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  stripContent: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  stripCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.offer,
    borderStyle: "dashed",
    backgroundColor: colors.card,
  },
  stripTitle: { fontSize: 13, fontWeight: "800", color: colors.foreground },
  stripCode: { fontSize: 11, fontWeight: "700", color: colors.offer, marginTop: 1 },
  wrap: { gap: spacing.sm },
  flex: { flex: 1 },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.card,
  },
  input: { flex: 1, height: 46, fontSize: 15, fontWeight: "700", color: colors.foreground, letterSpacing: 1 },
  applyText: { fontSize: 14, fontWeight: "800", color: colors.primary },
  applyDisabled: { color: colors.mutedForeground },
  error: { fontSize: 13, color: colors.destructive, fontWeight: "600" },
  appliedCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.accent,
  },
  appliedTitle: { fontSize: 14, fontWeight: "800", color: colors.foreground },
  appliedSub: { fontSize: 12, color: colors.mutedForeground, marginTop: 2 },
  offerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: "dashed",
    backgroundColor: colors.card,
  },
  offerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.muted,
  },
  offerTitle: { fontSize: 14, fontWeight: "800", color: colors.foreground },
  offerSub: { fontSize: 12, color: colors.mutedForeground, marginTop: 2 },
  codeChip: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 6 },
  codeText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.offer,
    letterSpacing: 1,
    borderWidth: 1,
    borderColor: colors.offer,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  scopeText: { fontSize: 11, color: colors.mutedForeground, fontWeight: "600" },
  offerApply: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  muted: { fontSize: 13, color: colors.mutedForeground },
  pressed: { opacity: 0.7 },
});
