import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { BadgePercent, Truck } from "lucide-react-native";
import * as api from "../../src/features/vendor/api/vendor";
import type { Coupon, CouponDiscountType, CreateCouponInput } from "../../src/features/vendor/model";
import { formatINR } from "../../src/features/vendor/rules";
import { showToast } from "../../src/native/toast";
import {
  ActionButton,
  Card,
  EmptyState,
  ErrorNote,
  Field,
  Loading,
  palette,
  Screen,
  Section,
  Tag,
  TopBar,
  useVendorMutation,
} from "../../src/native/ui";

type FormState = {
  code: string;
  title: string;
  discountType: CouponDiscountType;
  percentOff: string;
  maxDiscountAmount: string;
  minOrderAmount: string;
  validDays: string;
  usageLimit: string;
};

const emptyForm: FormState = {
  code: "",
  title: "",
  discountType: "PERCENTAGE",
  percentOff: "10",
  maxDiscountAmount: "",
  minOrderAmount: "",
  validDays: "30",
  usageLimit: "",
};

const describe = (coupon: Coupon) => {
  const main =
    coupon.discountType === "FREE_DELIVERY"
      ? "Free delivery"
      : `${coupon.percentOff ?? 0}% off${coupon.maxDiscountAmount ? ` up to ${formatINR(coupon.maxDiscountAmount)}` : ""}`;
  return coupon.minOrderAmount > 0 ? `${main} · min order ${formatINR(coupon.minOrderAmount)}` : main;
};

const isExpired = (coupon: Coupon) => Boolean(coupon.endsAt && new Date(coupon.endsAt) < new Date());

/** Parses an optional positive number field; undefined when blank. */
const optionalNumber = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

export default function OffersScreen() {
  const coupons = useQuery({ queryKey: ["vendor", "coupons"], queryFn: api.getCoupons });
  const [form, setForm] = useState<FormState>(emptyForm);
  const [creating, setCreating] = useState(false);

  const create = useVendorMutation(
    (input: CreateCouponInput) => api.createCoupon(input),
    "Coupon created. Customers can use it now.",
  );
  const toggle = useVendorMutation(
    (coupon: Coupon) => api.updateCoupon(coupon.id, { isActive: !coupon.isActive }),
    "Coupon updated",
  );

  const set = (key: keyof FormState) => (value: string) => setForm({ ...form, [key]: value });

  const submit = () => {
    const code = form.code.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(code)) {
      showToast("Use 4–20 letters or numbers, no spaces (e.g. SHARMA20).", {
        tone: "error",
        title: "Check the coupon code",
      });
      return;
    }
    if (form.title.trim().length < 3) {
      showToast("Give the offer a short title customers will see.", {
        tone: "error",
        title: "Title needed",
      });
      return;
    }
    const percentOff = Number(form.percentOff);
    if (form.discountType === "PERCENTAGE" && !(percentOff >= 1 && percentOff <= 100)) {
      showToast("Percentage must be between 1 and 100.", { tone: "error", title: "Check the discount" });
      return;
    }
    const maxDiscount = optionalNumber(form.maxDiscountAmount);
    const minOrder = optionalNumber(form.minOrderAmount);
    const validDays = optionalNumber(form.validDays);
    const usageLimit = optionalNumber(form.usageLimit);
    if ([maxDiscount, minOrder, validDays, usageLimit].some((n) => Number.isNaN(n))) {
      showToast("Amounts, days and limits must be positive numbers.", {
        tone: "error",
        title: "Check the numbers",
      });
      return;
    }

    const input: CreateCouponInput = {
      code,
      title: form.title.trim(),
      discountType: form.discountType,
      ...(form.discountType === "PERCENTAGE" ? { percentOff } : {}),
      ...(form.discountType === "PERCENTAGE" && maxDiscount ? { maxDiscountAmount: maxDiscount } : {}),
      ...(minOrder ? { minOrderAmount: minOrder } : {}),
      ...(validDays
        ? { endsAt: new Date(Date.now() + Math.round(validDays) * 86_400_000).toISOString() }
        : {}),
      ...(usageLimit ? { usageLimit: Math.round(usageLimit) } : {}),
    };

    create.mutate(input, {
      onSuccess: () => {
        setForm(emptyForm);
        setCreating(false);
      },
    });
  };

  return (
    <Screen>
      <TopBar title="Offers & coupons" back backFallback="/(tabs)/store" />

      {!creating ? (
        <Section>
          <ActionButton title="Create coupon" onPress={() => setCreating(true)} />
        </Section>
      ) : (
        <Section title="New coupon">
          <Card>
            <Text style={{ color: palette.muted, fontSize: 12, fontWeight: "700", marginBottom: 6 }}>
              OFFER TYPE
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginBottom: 12 }}>
              <TypeOption
                selected={form.discountType === "PERCENTAGE"}
                onPress={() => setForm({ ...form, discountType: "PERCENTAGE" })}
                icon={<BadgePercent size={18} color={palette.primary} />}
                label="% off"
              />
              <TypeOption
                selected={form.discountType === "FREE_DELIVERY"}
                onPress={() => setForm({ ...form, discountType: "FREE_DELIVERY" })}
                icon={<Truck size={18} color={palette.primary} />}
                label="Free delivery"
              />
            </View>

            <Field
              label="Coupon code"
              placeholder="e.g. SHARMA20"
              autoCapitalize="characters"
              autoCorrect={false}
              value={form.code}
              onChangeText={(v) => set("code")(v.toUpperCase())}
            />
            <Field
              label="Title customers see"
              placeholder="e.g. 20% off on groceries"
              value={form.title}
              onChangeText={set("title")}
            />
            {form.discountType === "PERCENTAGE" ? (
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Discount %"
                    keyboardType="numeric"
                    value={form.percentOff}
                    onChangeText={set("percentOff")}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Up to ₹ (optional)"
                    keyboardType="numeric"
                    placeholder="No cap"
                    value={form.maxDiscountAmount}
                    onChangeText={set("maxDiscountAmount")}
                  />
                </View>
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="Min order ₹"
                  keyboardType="numeric"
                  placeholder="None"
                  value={form.minOrderAmount}
                  onChangeText={set("minOrderAmount")}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Valid for (days)"
                  keyboardType="numeric"
                  placeholder="No expiry"
                  value={form.validDays}
                  onChangeText={set("validDays")}
                />
              </View>
            </View>
            <Field
              label="Total uses (optional)"
              keyboardType="numeric"
              placeholder="Unlimited · each customer can use it once"
              value={form.usageLimit}
              onChangeText={set("usageLimit")}
            />
            <View style={{ gap: 10, marginTop: 6 }}>
              <ActionButton
                title={create.isPending ? "Creating…" : "Create coupon"}
                disabled={create.isPending}
                onPress={submit}
              />
              <ActionButton
                title="Cancel"
                secondary
                onPress={() => {
                  setCreating(false);
                  setForm(emptyForm);
                }}
              />
            </View>
          </Card>
        </Section>
      )}

      <Section title="Your coupons">
        {coupons.isLoading ? <Loading /> : null}
        {coupons.error ? <ErrorNote message={coupons.error.message} /> : null}
        {coupons.data && !coupons.data.length ? (
          <EmptyState
            title="No coupons yet"
            body="Create a coupon to bring customers back. aasPass-wide offers (like WELCOME20) also apply at your store automatically."
          />
        ) : null}
        {coupons.data?.map((coupon) => {
          const expired = isExpired(coupon);
          const status = expired ? "Expired" : coupon.isActive ? "Active" : "Paused";
          return (
            <Card key={coupon.id} style={{ marginBottom: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: 16, fontWeight: "800", color: palette.ink, letterSpacing: 1 }}>
                  {coupon.code}
                </Text>
                <Tag
                  text={status}
                  tone={expired ? "neutral" : coupon.isActive ? "green" : "yellow"}
                />
              </View>
              <Text style={{ marginTop: 4, fontWeight: "700", color: palette.ink }}>{coupon.title}</Text>
              <Text style={{ marginTop: 2, color: palette.muted }}>{describe(coupon)}</Text>
              <Text style={{ marginTop: 6, color: palette.muted, fontSize: 12 }}>
                Used {coupon.usedCount}
                {coupon.usageLimit ? ` of ${coupon.usageLimit}` : ""} times
                {coupon.endsAt
                  ? ` · ${expired ? "ended" : "ends"} ${new Date(coupon.endsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`
                  : " · no expiry"}
              </Text>
              {!expired ? (
                <View style={{ marginTop: 10 }}>
                  <ActionButton
                    title={coupon.isActive ? "Pause coupon" : "Resume coupon"}
                    secondary
                    disabled={toggle.isPending}
                    onPress={() => toggle.mutate(coupon)}
                  />
                </View>
              ) : null}
            </Card>
          );
        })}
      </Section>
    </Screen>
  );
}

function TypeOption({
  selected,
  onPress,
  icon,
  label,
}: {
  selected: boolean;
  onPress: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: selected ? palette.primary : palette.border,
        backgroundColor: selected ? palette.soft : palette.surface,
      }}
    >
      {icon}
      <Text style={{ fontWeight: "800", color: palette.ink }}>{label}</Text>
    </Pressable>
  );
}
